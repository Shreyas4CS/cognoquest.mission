/*
  =====================================================================
   COGNO AI-VISION MISSION  -  Robot firmware  (no LCD, fast BLE)
   by CognoSpace  ·  for CognoQuest
  =====================================================================
   ESP32 + L298N + 4 BO motors (2 per side), driven over BLE by the
   Cogno AI-Vision Mission web app (Mission page: W A S D / arrow keys).

   What changed in this version
     - LCD removed (it was slowing the loop down and delaying commands)
     - Faster BLE connect: quick advertising, BLE starts right at boot,
       no splash screen, re-advertises instantly after a disconnect
     - Less delay: asks the laptop for a 7.5-15 ms BLE connection interval
       (default is often 30-50 ms) and the loop never blocks
     - Motors start reliably: short full-power "kick" when a wheel starts
       or changes direction, then the real speed
     - Direction fixes in one place: INVERT_LEFT / INVERT_RIGHT / SWAP_SIDES
     - Test without the app: type D,60,60 or S in the Serial Monitor
     - Built-in LED (GPIO2): blinking = waiting, solid = laptop connected

   Board: "ESP32 Dev Module"   Partition: "Huge APP (3MB No OTA)"
   Works on ESP32 Arduino core 2.x and 3.x. No extra libraries needed.

   BLE name : CognoAIV-Car-01   (keep the "Cogno" start; give every robot its own number)
   Service  : Nordic UART  6E400001-B5A3-F393-E0A9-E50E24DCCA9E

   WIRING (your pins)
   L298N : ENA->GPIO13, IN1->GPIO12, IN2->GPIO14   (left motors,  OUT1/OUT2)
           ENB->GPIO27, IN3->GPIO26, IN4->GPIO25   (right motors, OUT3/OUT4)
           Remove the ENA/ENB jumpers. L298N GND must join ESP32 GND.
   Note: GPIO12 is a boot pin. If the ESP32 will not boot/upload while the
         L298N is connected, unplug IN1 during upload (or move it to GPIO33).

   COMMANDS (text lines ending in '\n'; from the app or the Serial Monitor)
     D,<left>,<right>   drive, each -100..100 (the app repeats it every 200 ms)
     S                  stop
     P                  ping  -> PONG
     H                  hello -> I,<firmware>,<name>
   The robot answers M,<left>,<right> when the wheel speeds change.
  =====================================================================
*/

#include <Arduino.h>
#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLEUtils.h>
#include <BLE2902.h>

// ---------- Settings ----------
#define DEVICE_NAME   "CognoAIV-Car-01"
#define FW_VERSION    "aiv-1.1"
#define SVC_UUID      "6e400001-b5a3-f393-e0a9-e50e24dcca9e"
#define RX_UUID       "6e400002-b5a3-f393-e0a9-e50e24dcca9e"   // laptop -> ESP32
#define TX_UUID       "6e400003-b5a3-f393-e0a9-e50e24dcca9e"   // ESP32 -> laptop

// Motor pins (your wiring)
#define ENA 13
#define IN1 12
#define IN2 14
#define ENB 27
#define IN3 26
#define IN4 25

#define LED_PIN 2            // built-in LED on most ESP32 boards

#define PWM_FREQ 1000
#define PWM_RES  8           // 0-255
#define MIN_PWM  110         // lowest PWM that still turns the wheels on the floor
#define KICK_PWM 255         // short full-power start so the wheels don't stall
#define KICK_MS  60

#define CMD_TIMEOUT_MS 800   // no drive command for this long -> stop (safety)

// ---- Direction fixes (change these instead of re-wiring) ----
// Press W (forward):
//   robot spins in place       -> flip ONE side (INVERT_LEFT or INVERT_RIGHT)
//   robot goes backwards       -> flip BOTH
//   A turns right / D turns left -> SWAP_SIDES true
#define INVERT_LEFT  false
#define INVERT_RIGHT false
#define SWAP_SIDES   false

// ---------- BLE ----------
BLEServer*         pServer = nullptr;
BLECharacteristic* pTx     = nullptr;
volatile bool bleConnected = false;
volatile bool connEvent    = false;
volatile bool discEvent    = false;

struct Chunk { uint8_t len; char data[64]; };
QueueHandle_t rxQueue;

// ---------- Motors ----------
struct Motor {
  uint8_t a, b, en, ch;
  bool invert;
  int  speed;                 // current -100..100
  unsigned long kickUntil;    // while kicking, run at KICK_PWM
};
Motor mL = {IN1, IN2, ENA, 0, INVERT_LEFT,  0, 0};
Motor mR = {IN3, IN4, ENB, 1, INVERT_RIGHT, 0, 0};

String lineBuf, serialBuf;
unsigned long lastCmd = 0;
bool fromSerial = false;          // Serial Monitor tests are not stopped by the safety timer
int curL = 0, curR = 0;

void pwmSetup() {
#if defined(ESP_ARDUINO_VERSION_MAJOR) && ESP_ARDUINO_VERSION_MAJOR >= 3
  ledcAttach(ENA, PWM_FREQ, PWM_RES);
  ledcAttach(ENB, PWM_FREQ, PWM_RES);
#else
  ledcSetup(0, PWM_FREQ, PWM_RES); ledcAttachPin(ENA, 0);
  ledcSetup(1, PWM_FREQ, PWM_RES); ledcAttachPin(ENB, 1);
#endif
}

void pwmWrite(uint8_t ch, uint8_t pin, int duty) {
#if defined(ESP_ARDUINO_VERSION_MAJOR) && ESP_ARDUINO_VERSION_MAJOR >= 3
  ledcWrite(pin, duty);
#else
  ledcWrite(ch, duty);
#endif
}

int dutyFor(int speed) { return map(abs(speed), 0, 100, MIN_PWM, 255); }

void applyMotor(Motor& m, int speed) {           // speed -100..100
  if (m.invert) speed = -speed;
  if (abs(speed) < 5) {                          // stop (brake both inputs low)
    digitalWrite(m.a, LOW); digitalWrite(m.b, LOW);
    pwmWrite(m.ch, m.en, 0);
    m.speed = 0; m.kickUntil = 0;
    return;
  }
  bool starting = (m.speed == 0) || ((m.speed > 0) != (speed > 0));   // from stop or reversing
  digitalWrite(m.a, speed > 0 ? HIGH : LOW);
  digitalWrite(m.b, speed > 0 ? LOW : HIGH);
  if (starting) { m.kickUntil = millis() + KICK_MS; pwmWrite(m.ch, m.en, KICK_PWM); }
  else if (millis() >= m.kickUntil) pwmWrite(m.ch, m.en, dutyFor(speed));
  m.speed = speed;
}

void endKicks() {                                // called every loop: drop to real speed after the kick
  Motor* ms[2] = {&mL, &mR};
  for (Motor* m : ms) {
    if (m->kickUntil && millis() >= m->kickUntil) {
      m->kickUntil = 0;
      if (m->speed != 0) pwmWrite(m->ch, m->en, dutyFor(m->speed));
    }
  }
}

void notify(const char* msg);

void setDrive(int left, int right) {
  left  = constrain(left,  -100, 100);
  right = constrain(right, -100, 100);
  bool changed = (left != curL || right != curR);
  curL = left; curR = right;
  if (SWAP_SIDES) { applyMotor(mL, right); applyMotor(mR, left); }
  else            { applyMotor(mL, left);  applyMotor(mR, right); }
  if (changed) {
    char buf[24];
    snprintf(buf, sizeof(buf), "M,%d,%d\n", left, right);
    notify(buf);
  }
}

void stopMotors() { setDrive(0, 0); }

// =====================================================================
//  BLE (callbacks stay tiny - real work happens in loop())
// =====================================================================
class ServerCB : public BLEServerCallbacks {
  void onConnect(BLEServer* s, esp_ble_gatts_cb_param_t* param) {
    // ask for a short connection interval (7.5-15 ms) = commands arrive much faster
    s->updateConnParams(param->connect.remote_bda, 6, 12, 0, 300);
    bleConnected = true; connEvent = true;
  }
  void onDisconnect(BLEServer* s) { bleConnected = false; discEvent = true; }
};

class RxCB : public BLECharacteristicCallbacks {
  void onWrite(BLECharacteristic* c) {
    auto v = c->getValue();                       // std::string (core 2.x) or String (core 3.x)
    size_t n = v.length();
    const char* p = v.c_str();
    for (size_t i = 0; i < n; ) {
      Chunk ch;
      size_t take = (n - i > sizeof(ch.data)) ? sizeof(ch.data) : (n - i);
      memcpy(ch.data, p + i, take);
      ch.len = (uint8_t)take;
      xQueueSend(rxQueue, &ch, 0);
      i += take;
    }
  }
};

void notify(const char* msg) {
  if (!bleConnected || !pTx) return;
  pTx->setValue((uint8_t*)msg, strlen(msg));
  pTx->notify();
}

void bleSetup() {
  BLEDevice::init(DEVICE_NAME);
  BLEDevice::setPower(ESP_PWR_LVL_P9);           // strongest signal = faster, steadier link
  BLEDevice::setMTU(185);
  pServer = BLEDevice::createServer();
  pServer->setCallbacks(new ServerCB());

  BLEService* svc = pServer->createService(SVC_UUID);
  pTx = svc->createCharacteristic(TX_UUID, BLECharacteristic::PROPERTY_NOTIFY);
  pTx->addDescriptor(new BLE2902());
  BLECharacteristic* rx = svc->createCharacteristic(
      RX_UUID, BLECharacteristic::PROPERTY_WRITE | BLECharacteristic::PROPERTY_WRITE_NR);
  rx->setCallbacks(new RxCB());
  svc->start();

  BLEAdvertising* adv = BLEDevice::getAdvertising();
  adv->addServiceUUID(SVC_UUID);
  adv->setScanResponse(true);                    // name goes in the scan response
  adv->setMinInterval(0x20);                     // advertise every 20-30 ms = found quickly
  adv->setMaxInterval(0x30);
  adv->setMinPreferred(0x06);                    // preferred connection interval 7.5 ms ...
  adv->setMaxPreferred(0x0C);                    // ... to 15 ms
  BLEDevice::startAdvertising();
}

// =====================================================================
//  Commands (same parser for BLE and the Serial Monitor)
// =====================================================================
void handleLine(String s) {
  s.trim();
  if (s.length() == 0) return;
  char k = toupper(s[0]);

  if (k == 'D') {                                // D,left,right
    int c1 = s.indexOf(',');
    int c2 = s.indexOf(',', c1 + 1);
    if (c1 < 0 || c2 < 0) return;
    setDrive(s.substring(c1 + 1, c2).toInt(), s.substring(c2 + 1).toInt());
    lastCmd = millis();
  }
  else if (k == 'S') { stopMotors(); lastCmd = millis(); }
  else if (k == 'P') { lastCmd = millis(); notify("PONG\n"); }
  else if (k == 'H') { notify("I," FW_VERSION "," DEVICE_NAME "\n"); }
}

void feed(String& buf, char c) {
  if (c == '\n') { handleLine(buf); buf = ""; }
  else if (c != '\r' && buf.length() < 96) buf += c;
}

// =====================================================================
//  Setup / Loop
// =====================================================================
void setup() {
  Serial.begin(115200);

  pinMode(IN1, OUTPUT); pinMode(IN2, OUTPUT);
  pinMode(IN3, OUTPUT); pinMode(IN4, OUTPUT);
  pinMode(LED_PIN, OUTPUT);
  pwmSetup();
  stopMotors();

  rxQueue = xQueueCreate(64, sizeof(Chunk));
  bleSetup();                                    // BLE starts straight away (no splash)
  Serial.println("Cogno AI-Vision robot ready - BLE: " DEVICE_NAME);
  Serial.println("Test without the app: type  D,60,60  (forward)  or  S  (stop)  [Serial Monitor: Newline]");
}

void loop() {
  // 1) Commands from BLE
  Chunk ch;
  while (xQueueReceive(rxQueue, &ch, 0) == pdTRUE)
    for (uint8_t i = 0; i < ch.len; i++) { fromSerial = false; feed(lineBuf, ch.data[i]); }

  // 2) Commands from the Serial Monitor (for testing motors without the app)
  while (Serial.available()) { fromSerial = true; feed(serialBuf, (char)Serial.read()); }

  // 3) End the start-up kick and run at the real speed
  endKicks();

  // 4) Connection changes
  if (connEvent) {
    connEvent = false;
    lineBuf = "";
    lastCmd = millis();
    Serial.println("Laptop connected");
    notify("READY\n");
  }
  if (discEvent) {
    discEvent = false;
    stopMotors();
    Serial.println("Laptop disconnected - advertising again");
    BLEDevice::startAdvertising();               // reconnect straight away
  }

  // 5) Safety: the app repeats D every ~200 ms while a key is held
  if (!fromSerial && (curL != 0 || curR != 0) && millis() - lastCmd > CMD_TIMEOUT_MS) {
    stopMotors();
    Serial.println("Safety stop: no command");
  }

  // 6) Status LED: blink while waiting, solid when connected
  digitalWrite(LED_PIN, bleConnected ? HIGH : ((millis() / 400) % 2));

  delay(1);
}