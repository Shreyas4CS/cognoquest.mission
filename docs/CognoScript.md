# CognoScript: student reference

CognoScript is a small language that looks like Python. You use it to tell the robot what to do when its AI sees something. Write it on the **Conditions** page: switch to **Code**.

## How your rules run

- Each rule is its own **card** in the list.
- There are **no variables**. Functions remember for you: `count()`, `seen_ever()`, `last_seen()`, `between()`, `elapsed()`.
- About **10 times a second** (one *tick*), **every** switched-on rule runs, from top to bottom.
- **Top rule wins.** The first rule (highest in the list) that calls a **motor action** drives the robot for that tick. Drag cards to change the order.
- Inside one rule, **timed** actions (`forward(40, 1)`, `turn_left()`, `wait(2)`…) run one after another; among untimed ones the **last** counts.
- **Every card still runs.** A lower card still prints, beeps or takes a photo even when a higher card is driving. Only the *motor actions* follow "top rule wins".
- **Default** (the pinned bottom card) drives only when **no** rule called a motor action, e.g. `forward()`.
- **Timed actions** such as `stop(2)`, `turn_left(90)` or `forward(50, 1)` keep the motors busy until they finish. New motor actions are ignored until then, but every rule keeps running.
- **Your keys always win**, except inside an **autonomous zone** (after the AUTO ZONE card is scanned) until the ZONE EXIT card.
- **Space** or the big **STOP** button stops the code and the motors at any time.
- Any error stops the robot, shows the line in the Console, and pauses the code.

## Writing a rule card

```
when:
    see("red_light") and confidence("red_light") > 0.85
do:
    stop(2)
```

`when:` holds **one** condition. Join several with `and` / `or`. `do:` holds what to do (indented 4 spaces). A card can also be plain code:

```
if see("school_zone"):
    speed(30)
elif see("cone"):
    turn_left(45)
else:
    pass
```

## Syntax

| What | Example |
|---|---|
| Count / remember | `count("cone") == 3` &nbsp; `seen_ever("Parking")` &nbsp; `last_seen("Hospital") < 5` &nbsp; `between("School zone", "School zone end")` |
| Choices | `if` … `:` &nbsp; `elif` … `:` &nbsp; `else:` (indent the lines inside) |
| Repeat (up to 20) | `repeat 3:` |
| Compare | `==` `!=` `<` `>` `<=` `>=` |
| Maths | `+` `-` `*` `/` `%` and `( )` &nbsp; text: `"Cones: " + cones` |
| Logic | `and` `or` `not` |
| Comment | `# anything after # is ignored` |
| Do nothing | `pass` |

There are **no** `while` loops, no `def` functions and no `import`. Your rules already repeat every tick.

## Built-in functions

**What the AI sees**

| Function | Gives |
|---|---|
| `see("label")` | `true` if this is the AI's top guess **and** it is sure enough (organiser setting, normally 0.6) |
| `confidence("label")` | how sure the AI is right now, from `0` to `1` |
| `seen_new("label")` | `true` only on the **first tick** the object appears (it must be gone for 1 s before it counts as new again) |
| `count("label")` | how many separate times it has appeared this mission (same 1 s rule) |
| `last_seen("label")` | seconds since it was last seen (`9999` if never) |
| `seen_ever("label")` | `true` once it has been seen at least once this mission |
| `between("start", "end")` | `true` after you saw the first object and before you see the second (a zone) |
| `top()` | the name of the AI's top guess (`""` if nothing) |

Labels ignore capitals, spaces and `_`: `"Red light"` is the same as `"red_light"`.

**Inputs**

| Function | Gives |
|---|---|
| `key("w")` | `true` while that key is held (`"up"`, `"down"`, `"left"`, `"right"` work too) |
| `sensor("front")` | a robot sensor reading, e.g. distance in cm (`front`, `back`, `left`, `right`). It is `null` if the robot sends nothing; comparing `null` is always `false` |
| `timer()` | seconds since the mission started |
| `elapsed("name")` | seconds since `reset_timer("name")` |
| `reset_timer("name")` | starts or restarts a named stopwatch |

**Actions** (the ones marked 🚗 are motor actions: top rule wins)

| Function | Does |
|---|---|
| `forward(speed?, seconds?)` 🚗 | drive forward (at your speed, or the one given). With seconds it is a timed move |
| `backward(speed?, seconds?)` 🚗 | drive backward |
| `turn_left(degrees)` 🚗 | spin left (90 if no number). Timed from your Step 3 calibration |
| `turn_right(degrees)` 🚗 | spin right |
| `stop(seconds?)` 🚗 | stop. With seconds it holds the stop that long |
| `speed(percent)` 🚗 | set the driving speed (15–100). The robot keeps going the same way |
| `beep(n)` | honk n times (1–5) |
| `capture()` | take the mission photo, like pressing C |
| `print(value)` | write to the Console |
| `abs(x)` `round(x)` `min(a, b)` `max(a, b)` | maths helpers |

## Every Rule Builder block, as code

Put these under `do:`. Timed actions in one card run **one after another**.

| Block | Code |
|---|---|
| Stop until… | `stop_until_gone("Red signal")` · `stop_until("Green signal")` |
| Stop and wait | `stop(3)` |
| Go forward · Reverse | `forward(50, 1)` · `backward(50, 1)` |
| Turn left · Turn right · U-turn | `turn_left(90)` · `turn_right(90)` · `u_turn()` |
| Curve left · Curve right | `curve_left(60, 1)` · `curve_right(60, 1)` |
| Change lane · Go around it · Victory dance | `change_lane("left")` · `go_around("right")` · `victory_dance()` |
| Change speed · Speed up by · Slow down by | `speed(40)` · `speed_up(10)` · `slow_down(10)` |
| Boost for a while · Slow down for a while | `boost(90, 3)` · `slow_for(40, 4)` |
| Wait · Repeat · Ignore it for a while | `wait(2)` · `repeat 3:` · `ignore_for(8)` |
| Auto drive zone (**keyboard OFF**) | `auto_zone(30)` |
| Speed limit zone | `speed_zone(30)` |
| Parking mode (**keyboard OFF**) · Parked! | `parking_mode(25, "backward")` · `parked()` |
| End the zone | `end_zone()` |
| Honk · Say it · Play a sound · Show on screen | `honk(2)` · `say("Stop!")` · `play_sound("siren")` · `show("STOP")` |
| Take a photo · Mark a checkpoint · Count it | `take_photo()` · `checkpoint()` · `count_it("Stop sign")` |

**How long a zone lasts:** inside `if between("A", "B"):` it is ON while that is true. In a plain `if` card it is ON only while that line runs. In a `when:` card called once (e.g. with `seen_new`) it stays ON until `end_zone()` or `parked()` (safety: 60 s). With seconds, e.g. `auto_zone(30, 8)`, it is ON for 8 s. `Space` always stops everything.

## Buttons

**Check** finds mistakes without running. **Test** runs your saved cards on the live camera with the **motors off** and shows what the robot *would* do, which rule is in control, and which lines ran. **Run** arms your code for the mission. **Stop** stops everything.

## Example 1: traffic rules

*Rule 1: Red light stop*
```
when:
    see("red_light") and confidence("red_light") > 0.85
do:
    stop(2)
```
*Rule 2: School zone*
```
if between("school_zone", "school_zone_end"):
    forward(30)
```
*Default:* `forward()`

## Example 2: count cones, turn at the third

```
when:
    seen_new("cone") and count("cone") == 3
do:
    beep(2)
    turn_left(90)
```
*Default:* `forward()`

## Example 3: timers and sensors

*Rule 1: Too close*
```
when:
    sensor("front") < 15
do:
    backward(40, 0.5)
```
*Rule 2: Honk every 10 s* (no motor action, so it never blocks other rules)
```
when:
    elapsed("lap") > 10
do:
    beep(1)
    reset_timer("lap")
```
*Default:* `forward(50)`

## Common error messages

- `Line 4: "red_lite" is not one of your objects. Did you mean "red_light"?` means you have a typo in the label.
- `Line 7: expected ':' after elif` means you need to add `:` at the end of the line.
- `CognoScript has no variables` means: use a function instead, e.g. `count("cone") == 3`.
- `put the name in quotes: see("cone")` and `write forward() with brackets` say exactly what to fix.
- Forgiving: UPPER/lower case does not matter, the end `:` is optional, `else if` = `elif`, `&& || !` = `and or not`, and text compares ignore case.
- `this line is indented differently…` means you should use exactly 4 spaces per level.
