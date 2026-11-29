# Vibration wristband: build guide

The wristband is a small vibration motor on your wrist, controlled by the web app over a USB cable. It replaces Lenire's tongue electrodes with something safe, cheap and easy to build: it runs on USB power and only vibrates.

## What you need

You already have the main parts, so there's nothing to order.

| Part | Notes |
|---|---|
| **Vibration motor module**, such as the QYF-740 | A coin vibration motor on a small board with a driver transistor. It has three pins: IN (sometimes labelled S or SIG), VCC and GND. It runs on 5 V and draws up to about 60 mA, which the Arduino can supply. |
| **Arduino Uno** and its USB cable | An Uno R3 or any Uno-compatible clone. |
| **3 jumper wires**, 20-30 cm long | Female-to-male fits most modules (pins on the module, sockets on the Uno). If yours are short, join two end to end. |
| **Sweatband or Velcro strap**, and **electrical tape** | To hold the module against your wrist. |

Keep a second motor module as a spare for the fair.

## How accurate is it?

The QYF-740 uses an *eccentric rotating mass* (ERM) motor, which spins a tiny off-centre weight. It needs roughly 20-50 ms to spin up after the Arduino switches it on, and it coasts to a stop rather than stopping instantly. That's fine for this project:

- The Timing Lab measures the start-up delay with the microphone. **Use this run's median as the correction** then subtracts it, together with any headphone delay.
- Only the trial-to-trial *variation* can't be corrected. Measuring it is what Experiment 2 is for.
- The firmware starts gentler buzzes with 20 ms at full power. They spin up as quickly as a full-strength buzz, so the same correction applies.

## Optional upgrade: a linear resonant actuator (LRA)

You don't need this. An LRA starts in about 10 ms, and its driver chip brakes it to a quick stop. Testing both motor types would add an "ERM vs. LRA" comparison to Experiment 2. When the firmware finds the LRA board, it uses it instead of the motor module.

| Part | SparkFun SKU | Price |
|---|---|---|
| [Qwiic Haptic Driver - DA7280](https://www.sparkfun.com/sparkfun-qwiic-haptic-driver-da7280.html), with an LRA already attached | ROB-17590 | $16.95 |
| [Flexible Qwiic Cable - 500mm](https://www.sparkfun.com/flexible-qwiic-cable-500mm.html) | PRT-17257 | $2.75 |
| [RedBoard Qwiic](https://www.sparkfun.com/sparkfun-redboard-qwiic.html), used in place of your Uno. It has a Qwiic plug for the haptic board, the motor module's wires go into the same pins as on the Uno, and in the Arduino IDE you choose "Arduino Uno". | DEV-15123 | $21.95 |

The haptic board uses 3.3 V signals, so don't wire it straight to the Uno's 5 V pins. If you can solder, a [Qwiic Shield for Arduino](https://www.sparkfun.com/sparkfun-qwiic-shield-for-arduino.html) (DEV-14352, $7.75) on top of your Uno does the conversion instead of the RedBoard. Prices are as listed in late November 2026.

Don't swap in a smartwatch, fitness band or commercial haptic band. A web page can't trigger their vibration, let alone with millisecond timing.

## Wiring

Connect the wires while the Uno is unplugged.

| Motor module pin | Arduino Uno pin |
|---|---|
| VCC (or +) | 5V |
| GND (or −) | GND |
| IN (or S / SIG) | 9 (marked ~9) |

1. Put electrical tape over the back of the module so no solder joints touch your skin. Tape the jumper-wire joints too, so they can't pull apart.
2. Strap the module firmly to the inside of your wrist with the sweatband or strap.
3. Connect the Uno to the laptop with its USB cable.

## Flashing the firmware

1. Install the [Arduino IDE](https://www.arduino.cc/en/software).
2. In **Tools → Manage Libraries**, install **SparkFun Qwiic Haptic Driver DA7280 Library**. The sketch needs it even without the haptic board.
3. Open `firmware/wristband/wristband.ino`. Choose **Tools → Board → Arduino AVR Boards → Arduino Uno**, then the Uno's port in **Tools → Port**.
4. Click **Upload**. The sketch has been compile-checked for the Arduino Uno with this library (version 1.1.4).
5. The motor should now be still. If it buzzes nonstop, your module turns on when IN is LOW: change `MOTOR_ACTIVE_LOW` to `true` near the top of the sketch and upload again.
6. Open **Tools → Serial Monitor**, set it to 115200 baud and **New Line**, and send `V`. The reply should be `V tinnitus-compass-wristband 3 erm`. (`... 3 lra` means it found the optional haptic board.)
7. Send `B300,255`: the motor should buzz for 0.3 s. Then send `B300,60`, the gentlest setting in the app. If that one doesn't buzz, raise `ERM_MIN` (default 100) and upload again.
8. Close the Serial Monitor before using the app, because only one program can use the port at a time.

If Windows doesn't show a port, your Uno is probably a clone with a CH340 USB chip: install its driver (search "CH340 driver").

Using an Uno R4 or an ESP32? The same sketch should work once you install that board in **Tools → Board → Boards Manager**. On an ESP32, set `MOTOR_PIN` to an output pin such as 25. Only the Uno R3 version has been compile-checked.

## Connecting to the app

1. Open the app in **Chrome or Edge** on a computer. Web Serial doesn't work in Firefox or Safari.
2. Go to **Wristband → Connect USB wristband** and pick the Uno's port. Its name usually includes "Arduino Uno", "USB Serial Device" or "CH340".
3. The Uno restarts when the app connects. After about 2 seconds, the status should read **"USB wristband connected · vibration motor (ERM)"**.
4. **Test buzz** should vibrate the wristband, and **Ping** should show a round trip of a few milliseconds.
5. The **Strength** slider sets the motor's power. If gentle settings don't vibrate, raise `ERM_MIN` in the sketch. With the optional haptic board, adjust `LRA_MAX` instead (default 64, maximum 127).

For Experiment 2, press the motor module against the laptop next to its microphone, so the microphone hears its hum (roughly 150-200 Hz). Run **Buzz only** first to check that the buzz is detected. The Timing Lab records the actuator (`erm` or `lra`) in the CSV's `actuator` column.

No hardware yet? **Use on-screen simulator** shows a pulsing circle instead. On an Android phone, **Use phone vibration** uses the phone's own motor.

## Safety

- Power comes only from the USB cable: 5 V, and no batteries against the skin.
- The firmware limits every buzz to 2 seconds. Stop if the vibration is uncomfortable.
- This is a vibration device, not electrical stimulation. Don't modify it to pass current through the body.
- Under science fair rules (ISEF), having **other people** try the wristband counts as testing a prototype on human participants and needs ethics-board (IRB) approval first. Demonstrating it on yourself, and showing the Timing Lab measurements, does not.
