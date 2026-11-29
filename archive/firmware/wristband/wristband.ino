// Tinnitus Compass wristband firmware (Arduino Uno / SparkFun RedBoard Qwiic, ESP32, and other Arduino boards).
//
// Drives the wristband's vibration when the web app sends a command over the USB cable. It works with
// either kind of actuator, detected automatically at start-up:
//   - A vibration motor module on MOTOR_PIN, such as the QYF-740 (a coin motor with a driver transistor;
//     pins IN, VCC, GND). These are eccentric rotating mass motors (ERMs), which take 20-50 ms to spin up.
//   - SparkFun Qwiic Haptic Driver DA7280 (with its built-in linear resonant actuator, LRA) on the
//     Qwiic / I2C port. If it's found, it's used instead of the motor module: an LRA starts in about
//     10 ms and the driver brakes it to a quick stop.
//
// Commands (115200 baud, one per line):
//   B<ms>,<strength>   buzz for <ms> milliseconds at strength 0-255, e.g. "B150,255"
//   P                  ping: replies "P" (the app uses this to measure USB round-trip time)
//   V                  version: replies "V tinnitus-compass-wristband 3 erm" (or "... 3 lra")
//
// Needs the "SparkFun Qwiic Haptic Driver DA7280 Library" (Arduino IDE: Tools > Manage Libraries), even
// with only a motor module. Wiring and set-up: docs/hardware.md.

#include <Wire.h>
#include <Haptic_Driver.h>

const int MOTOR_PIN = 9;                // motor module's IN pin: pin 9 on Uno/RedBoard, e.g. 25 on an ESP32
const bool MOTOR_ACTIVE_LOW = false;    // set to true if the module buzzes nonstop after flashing (it turns on when IN is LOW)
const uint8_t ERM_MIN = 100;            // motor power (0-255) for the gentlest buzz; raise it if gentle buzzes don't vibrate
const unsigned long ERM_KICK_MS = 20;   // gentler buzzes start with this long at full power, so the motor spins up quickly
const unsigned long MAX_BUZZ_MS = 2000; // safety limit: no buzz lasts longer than 2 seconds
const uint8_t LRA_MAX = 64;             // DA7280 strength used for app strength 255 (the driver's maximum, 127, is very strong)

Haptic_Driver haptic;
bool useLra = false;

char line[24];
int len = 0;
unsigned long buzzStart = 0;
unsigned long buzzLength = 0;
uint8_t buzzStrength = 0;
bool buzzing = false;
bool kicking = false;
unsigned long lastFaultCheck = 0;

void setup() {
  pinMode(MOTOR_PIN, OUTPUT);
  motor(0);
  Serial.begin(115200);

  Wire.begin();
  Wire.setClock(400000); // fast I2C, so a buzz command reaches the driver sooner
#if defined(ARDUINO_ARCH_AVR)
  Wire.setWireTimeout(3000, true); // never hang if the I2C bus misbehaves
#endif
  // Check for the DA7280 directly: the library's own begin() check isn't reliable.
  Wire.beginTransmission(DEF_ADDR);
  bool found = Wire.endTransmission() == 0;
  haptic.begin();
  if (found && haptic.defaultMotor()) {
    haptic.enableFreqTrack(false); // as in SparkFun's example: avoids faults when the board is pressed or squeezed
    haptic.enableRapidStop(true);  // active braking for a crisp stop
    haptic.setOperationMode(DRO_MODE); // strength is written directly over I2C
    haptic.setVibrate(0);
    clearFaults();
    useLra = true;
  }
}

void loop() {
  while (Serial.available() > 0) {
    char c = Serial.read();
    if (c == '\n' || c == '\r') {
      if (len > 0) {
        line[len] = '\0';
        handle(line);
        len = 0;
      }
    } else if (len < (int)sizeof(line) - 1) {
      line[len++] = c;
    }
  }
  if (buzzing && kicking && millis() - buzzStart >= ERM_KICK_MS) {
    motor(buzzStrength);
    kicking = false;
  }
  if (buzzing && millis() - buzzStart >= buzzLength) {
    motor(0);
    buzzing = false;
  }
  // The DA7280 stops after a fault (for example if it was squeezed hard). Clear faults while idle.
  if (useLra && !buzzing && millis() - lastFaultCheck >= 1000) {
    lastFaultCheck = millis();
    clearFaults();
  }
}

void clearFaults() {
  uint8_t event = haptic.getIrqEvent();
  if (event) {
    haptic.clearIrq(event);
    haptic.setOperationMode(DRO_MODE);
  }
}

// strength 0-255
void motor(uint8_t strength) {
  if (useLra) {
    haptic.setVibrate((uint16_t)strength * LRA_MAX / 255);
  } else {
    // A coin motor stalls at low power, so strengths 1-255 map onto ERM_MIN-255.
    uint8_t power = strength == 0 ? 0 : map(strength, 1, 255, ERM_MIN, 255);
    analogWrite(MOTOR_PIN, MOTOR_ACTIVE_LOW ? 255 - power : power);
  }
}

void handle(const char *cmd) {
  if (cmd[0] == 'B') {
    long ms = 100;
    long strength = 255;
    sscanf(cmd + 1, "%ld,%ld", &ms, &strength);
    buzzLength = constrain(ms, 1, (long)MAX_BUZZ_MS);
    buzzStrength = constrain(strength, 0, 255);
    // Kick-start the motor, so a gentle buzz starts as quickly as a full one and the Timing Lab's correction still fits.
    kicking = !useLra && buzzStrength > 0 && buzzStrength < 255;
    motor(kicking ? 255 : buzzStrength);
    buzzStart = millis();
    buzzing = true;
  } else if (cmd[0] == 'P') {
    Serial.println("P");
  } else if (cmd[0] == 'V') {
    Serial.println(useLra ? "V tinnitus-compass-wristband 3 lra" : "V tinnitus-compass-wristband 3 erm");
  }
}
