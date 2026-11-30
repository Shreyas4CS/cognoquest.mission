/*
  =====================================================================
   COGNO AI-VISION MISSION  -  Robot firmware
   by CognoSpace  ·  for CognoQuest
  =====================================================================
   ESP32 + L298N + 4 BO motors (2 per side) + 20x4 I2C LCD, driven over
   BLE by the Cogno AI-Vision Mission web app on the master laptop
   (Mission page: W A S D / arrow keys).

   The laptop does all the vision. The ESP32 just:
     - receives drive commands over BLE and runs the motors
     - shows connection, direction and wheel speeds on the 20x4 LCD
     - stops the motors by itself if commands stop arriving (safety)

   Libraries (Library Manager):
     - LiquidCrystal_I2C  (Frank de Brabander)
   BLE comes with the ESP32 board package (works on core 2.x and 3.x).

   Board: "ESP32 Dev Module"   Partition: "Huge APP (3MB No OTA)"
          (BLE is big - pick Huge APP if the sketch is too large)

   BLE name : CognoAIV-Car-01   (must start with "Cogno" for the app's default filter;
                                 give every team's robot its own number)
   Service  : Nordic UART  6E400001-B5A3-F393-E0A9-E50E24DCCA9E

   WIRING  (same as Cogno Pilot)
   LCD I2C : SDA->GPIO21, SCL->GPIO22, VCC->5V, GND->GND
             (address 0x27, try 0x3F if blank)
   L298N   : ENA->GPIO25, IN1->GPIO26, IN2->GPIO27   (left motors, OUT1/OUT2)
             ENB->GPIO13, IN3->GPIO32, IN4->GPIO33   (right motors, OUT3/OUT4)
             Remove ENA/ENB jumpers. L298N GND must join ESP32 GND.
             4 BO motors: the two left motors in parallel on OUT1/OUT2,
                          the two right motors in parallel on OUT3/OUT4.

   COMMANDS (text, each ends with '\n', may arrive in 20-byte pieces)
     D,<left>,<right>   drive, each -100..100   (the app repeats it every 200 ms)
     S                  stop
     T,<row>,<text>     write LCD row 0..3 (the robot then pauses its own
                        status screen for a few seconds)
     C                  clear LCD
     P                  ping (keeps the watchdog happy, answers PONG)
     H                  hello (answers I,<firmware>,<name>)
   The robot answers M,<left>,<right> whenever the wheel speeds change.
  =====================================================================
*/

#include <Arduino.h>
#include <Wire.h>
#include <LiquidCrystal_I2C.h>
#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLEUtils.h>
#include <BLE2902.h>

// ---------- Settings ----------
#define DEVICE_NAME   "CognoAIV-Car-01"
#define FW_VERSION    "aiv-1.0"
#define SVC_UUID      "6e400001-b5a3-f393-e0a9-e50e24dcca9e"
#define RX_UUID       "6e400002-b5a3-f393-e0a9-e50e24dcca9e"   // laptop -> ESP32
#define TX_UUID       "6e400003-b5a3-f393-e0a9-e50e24dcca9e"   // ESP32 -> laptop

#define LCD_ADDR 0x27
LiquidCrystal_I2C lcd(LCD_ADDR, 20, 4);

// Motor pins (same as Cogno Pilot)
#define ENA 13
#define IN1 12
#define IN2 14
#define ENB 27
#define IN3 26
#define IN4 25

#define PWM_FREQ 1000
#define PWM_RES  8          // 0-255
#define MIN_PWM  90         // minimum PWM so BO motors actually start

#define CMD_TIMEOUT_MS 600  // no drive command for this long -> stop (safety)
#define LCD_HOLD_MS    4000 // after a T command from the app, keep its text this long

// Flip these if a motor spins the wrong way (instead of swapping wires)
#define INVERT_LEFT  false
#define INVERT_RIGHT false

// ---------- BLE ----------
BLEServer*         pServer = nullptr;
BLECharacteristic* pTx     = nullptr;
volatile bool bleConnected = false;
volatile bool connEvent    = false;    // set in callback, handled in loop()
volatile bool discEvent    = false;

struct Chunk { uint8_t len; char data[64]; };
QueueHandle_t rxQueue;

// ---------- State ----------
String lineBuf;
unsigned long lastCmd = 0;
unsigned long lastIdleAnim = 0;
unsigned long lastLcd = 0;
unsigned long lcdHoldUntil = 0;
unsigned long connectedAt = 0;
bool moving = false;
bool safetyShown = false;
int idleFrame = 0;
int curL = 0, curR = 0;            // last wheel speeds (-100..100)
int shownL = 999, shownR = 999;    // what the LCD currently shows
unsigned long cmdCount = 0;

// =====================================================================
//  Motors
// =====================================================================
void pwmSetup() {
#if defined(ESP_ARDUINO_VERSION_MAJOR) && ESP_ARDUINO_VERSION_MAJOR >= 3
  ledcAttach(ENA, PWM_FREQ, PWM_RES);
  ledcAttach(ENB, PWM_FREQ, PWM_RES);
#else
  ledcSetup(0, PWM_FREQ, PWM_RES); ledcAttachPin(ENA, 0);
  ledcSetup(1, PWM_FREQ, PWM_RES); ledcAttachPin(ENB, 1);
#endif
}

void pwmWrite(int ch, int pin, int duty) {
#if defined(ESP_ARDUINO_VERSION_MAJOR) && ESP_ARDUINO_VERSION_MAJOR >= 3
  ledcWrite(pin, duty);
#else
  ledcWrite(ch, duty);
#endif
}

void setMotor(int a, int b, int enCh, int enPin, int speed) {   // speed -100..100
  if (abs(speed) < 8) {                    // dead-zone = stop
    digitalWrite(a, LOW); digitalWrite(b, LOW);
    pwmWrite(enCh, enPin, 0);
    return;
  }
  digitalWrite(a, speed > 0 ? HIGH : LOW);
  digitalWrite(b, speed > 0 ? LOW : HIGH);
  int duty = map(abs(speed), 0, 100, MIN_PWM, 255);
  pwmWrite(enCh, enPin, duty);
}

void notify(const char* msg);

void setDrive(int left, int right) {
  left  = constrain(left,  -100, 100);
  right = constrain(right, -100, 100);
  bool changed = (left != curL || right != curR);
  curL = left; curR = right;
  int l = INVERT_LEFT  ? -left  : left;
  int r = INVERT_RIGHT ? -right : right;
  setMotor(IN1, IN2, 0, ENA, l);
  setMotor(IN3, IN4, 1, ENB, r);
  moving = (abs(left) >= 8 || abs(right) >= 8);
  if (moving) safetyShown = false;
  if (changed) {
    char buf[24];
    snprintf(buf, sizeof(buf), "M,%d,%d\n", left, right);
    notify(buf);
  }
}

void stopMotors() { setDrive(0, 0); }

// =====================================================================
//  LCD helpers
// =====================================================================
void lcdLine(int row, String s) {
  while (s.length() < 20) s += ' ';
  lcd.setCursor(0, row);
  lcd.print(s.substring(0, 20));
}

String center(String s) {
  if (s.length() >= 20) return s.substring(0, 20);
  int pad = (20 - s.length()) / 2;
  String r = "";
  for (int i = 0; i < pad; i++) r += ' ';
  return r + s;
}

// custom characters: arrows for the direction line
byte chUp[8]    = {0b00100, 0b01110, 0b11111, 0b00100, 0b00100, 0b00100, 0b00100, 0b00000};
byte chDown[8]  = {0b00100, 0b00100, 0b00100, 0b00100, 0b11111, 0b01110, 0b00100, 0b00000};
byte chLeft[8]  = {0b00000, 0b00100, 0b01100, 0b11111, 0b01100, 0b00100, 0b00000, 0b00000};
byte chRight[8] = {0b00000, 0b00100, 0b00110, 0b11111, 0b00110, 0b00100, 0b00000, 0b00000};
byte chHalf[8]  = {0b11100, 0b11100, 0b11100, 0b11100, 0b11100, 0b11100, 0b11100, 0b00000};

void splash() {
  lcd.clear();
  lcdLine(0, center("COGNO AI-VISION"));
  lcdLine(1, center("Mission Robot"));
  lcdLine(2, center("by CognoSpace"));
  for (int i = 0; i < 20; i++) {           // loading bar
    lcd.setCursor(i, 3);
    lcd.write((uint8_t)255);               // full block
    delay(45);
  }
}

void showWaiting() {
  lcd.clear();
  lcdLine(0, center("COGNO AI-VISION"));
  lcdLine(1, "BLE: " DEVICE_NAME);
  lcdLine(2, "Waiting for laptop");
  lcdLine(3, center("Mission > Connect"));
  shownL = shownR = 999;
}

void showConnected() {
  lcd.clear();
  lcdLine(0, center("COGNO AI-VISION"));
  lcdLine(1, center("Laptop connected"));
  lcdLine(2, center("Ready to drive"));
  lcdLine(3, center("W A S D  /  arrows"));
  shownL = shownR = 999;
}

// one wheel as a small bar:  L+ ####..   (5 cells = 0..100 %)
String wheelBar(char side, int v) {
  String s = String(side);
  s += (v > 0) ? '+' : (v < 0) ? '-' : ' ';
  int cells = (abs(v) * 10 + 9) / 20;      // 0..5 half-steps rounded up
  for (int i = 0; i < 5; i++) s += (i < cells) ? (char)255 : '.';
  char pct[6]; snprintf(pct, sizeof(pct), "%3d%%", abs(v));
  return s + pct;                          // 11 chars
}

const char* dirName(int l, int r, uint8_t* icon) {
  *icon = ' ';
  if (abs(l) < 8 && abs(r) < 8) return "STOPPED";
  if (l > 0 && r > 0) { *icon = 0; return abs(l - r) < 10 ? "FORWARD" : (l < r ? "CURVE LEFT" : "CURVE RIGHT"); }
  if (l < 0 && r < 0) { *icon = 1; return "REVERSE"; }
  if (l < r) { *icon = 2; return "SPIN LEFT"; }
  *icon = 3; return "SPIN RIGHT";
}

// live drive screen (only redrawn when something changes, max ~7x a second)
void showDrive(bool force) {
  if (!force && curL == shownL && curR == shownR) return;
  if (!force && millis() - lastLcd < 140) return;
  lastLcd = millis();
  shownL = curL; shownR = curR;
  uint8_t icon;
  const char* d = dirName(curL, curR, &icon);
  lcd.setCursor(0, 1);
  if (icon != ' ') { lcd.write(icon); lcd.print(' '); } else lcd.print("  ");
  String dl = d; while (dl.length() < 18) dl += ' ';
  lcd.print(dl);
  lcdLine(2, wheelBar('L', curL) + " " + wheelBar('R', curR).substring(0, 8));
  unsigned long up = (millis() - connectedAt) / 1000;
  char l3[21]; snprintf(l3, sizeof(l3), "Link %02lu:%02lu  cmd %5lu", (up / 60) % 100, up % 60, cmdCount % 100000);
  lcdLine(3, l3);
}

// =====================================================================
//  BLE callbacks (keep them tiny - real work happens in loop())
// =====================================================================
class ServerCB : public BLEServerCallbacks {
  void onConnect(BLEServer* s)    { bleConnected = true;  connEvent = true; }
  void onDisconnect(BLEServer* s) { bleConnected = false; discEvent = true; }
};

class RxCB : public BLECharacteristicCallbacks {
  void onWrite(BLECharacteristic* c) {
    auto v = c->getValue();                // std::string (core 2.x) or String (core 3.x)
    size_t n = v.length();
    const char* p = v.c_str();
    size_t i = 0;
    while (i < n) {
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
  adv->setScanResponse(true);              // name goes in the scan response
  adv->setMinPreferred(0x06);
  adv->setMinPreferred(0x12);
  BLEDevice::startAdvertising();
}

// =====================================================================
//  Command parser
// =====================================================================
void handleLine(const String& s) {
  if (s.length() == 0) return;
  char k = s[0];

  if (k == 'D') {                                  // D,left,right
    int c1 = s.indexOf(',');
    int c2 = s.indexOf(',', c1 + 1);
    if (c1 < 0 || c2 < 0) return;
    int l = s.substring(c1 + 1, c2).toInt();
    int r = s.substring(c2 + 1).toInt();
    setDrive(l, r);
    lastCmd = millis(); cmdCount++;
  }
  else if (k == 'S') {                             // stop
    stopMotors();
    lastCmd = millis(); cmdCount++;
  }
  else if (k == 'T') {                             // T,row,text
    int c1 = s.indexOf(',');
    int c2 = s.indexOf(',', c1 + 1);
    if (c1 < 0 || c2 < 0) return;
    int row = s.substring(c1 + 1, c2).toInt();
    if (row < 0 || row > 3) return;
    lcdLine(row, s.substring(c2 + 1));
    lcdHoldUntil = millis() + LCD_HOLD_MS;
  }
  else if (k == 'C') {
    lcd.clear();
    lcdHoldUntil = millis() + LCD_HOLD_MS;
  }
  else if (k == 'P') {
    lastCmd = millis();
    notify("PONG\n");
  }
  else if (k == 'H') {
    notify("I," FW_VERSION "," DEVICE_NAME "\n");
  }
}

// =====================================================================
//  Setup / Loop
// =====================================================================
void setup() {
  Serial.begin(115200);

  pinMode(IN1, OUTPUT); pinMode(IN2, OUTPUT);
  pinMode(IN3, OUTPUT); pinMode(IN4, OUTPUT);
  pwmSetup();
  stopMotors();

  Wire.begin(21, 22);
  Wire.setClock(100000);
  lcd.init();
  lcd.backlight();
  lcd.createChar(0, chUp);
  lcd.createChar(1, chDown);
  lcd.createChar(2, chLeft);
  lcd.createChar(3, chRight);
  lcd.createChar(4, chHalf);
  splash();

  rxQueue = xQueueCreate(48, sizeof(Chunk));
  bleSetup();
  Serial.println("Cogno AI-Vision robot ready - BLE: " DEVICE_NAME);

  showWaiting();
}

void loop() {
  // 1) Bytes received over BLE -> assemble lines -> run commands
  Chunk ch;
  while (xQueueReceive(rxQueue, &ch, 0) == pdTRUE) {
    for (uint8_t i = 0; i < ch.len; i++) {
      char c = ch.data[i];
      if (c == '\n') { handleLine(lineBuf); lineBuf = ""; }
      else if (c != '\r' && lineBuf.length() < 96) lineBuf += c;
    }
  }

  // 2) Connection changes
  if (connEvent) {
    connEvent = false;
    lineBuf = "";
    lastCmd = millis();
    connectedAt = millis();
    cmdCount = 0;
    Serial.println("Laptop connected");
    showConnected();
    delay(150);
    notify("READY\n");
    lcdHoldUntil = millis() + 1500;          // keep "Laptop connected" on screen briefly
  }
  if (discEvent) {
    discEvent = false;
    stopMotors();
    Serial.println("Laptop disconnected");
    showWaiting();
    delay(300);
    BLEDevice::startAdvertising();           // let the laptop reconnect
  }

  // 3) Safety watchdog: the app sends D every ~200 ms while a key is held
  if (moving && millis() - lastCmd > CMD_TIMEOUT_MS) {
    stopMotors();
    if (bleConnected && !safetyShown) {
      lcdLine(3, "SAFETY STOP: NO CMD");
      lcdHoldUntil = millis() + 1500;
      safetyShown = true;
    }
    Serial.println("Watchdog: no command, stopped");
  }

  // 4) LCD: live drive screen while connected, little animation while waiting
  if (bleConnected) {
    if (millis() > lcdHoldUntil) {
      if (shownL == 999) {                   // first time after the splash: draw the header once
        lcd.clear();
        lcdLine(0, center("COGNO AI-VISION"));
        showDrive(true);
      } else showDrive(false);
    }
  } else if (millis() - lastIdleAnim > 400) {
    lastIdleAnim = millis();
    const char* f[4] = {"   ", ".  ", ".. ", "..."};
    lcd.setCursor(17, 2);
    lcd.print(f[idleFrame++ % 4]);
  }

  delay(2);
}
