// The vibration wristband. Three ways to connect:
//   "serial"    - the ESP32/Arduino wristband over a USB cable (Web Serial; Chrome or Edge on a computer)
//   "phone"     - the phone's own vibration motor (Android Chrome)
//   "simulated" - an on-screen pulse, so the app can be shown without hardware
// Firmware commands (firmware/wristband/wristband.ino): "B<ms>,<strength 0-255>" buzz, "P" ping,
// "V" version (the reply also says which actuator the board found: "erm" for a vibration motor module,
// "lra" for the DA7280 haptic driver).

const listeners = new Set();
let mode = "none";
let port = null;
let writer = null;
let pendingPing = null;
let board = null; // { version, actuator } from the firmware's "V" reply
const encoder = new TextEncoder();

export const serialSupported = () => "serial" in navigator;
export const phoneSupported = () => "vibrate" in navigator && /Android/i.test(navigator.userAgent);

export function status() {
  return mode;
}

export function details() {
  return board;
}

// Called with ("buzz", ms) for every pulse and ("status", mode) when the connection changes.
export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function emit(type, value) {
  for (const fn of listeners) fn(type, value);
}

export async function connectSerial() {
  await disconnect();
  port = await navigator.serial.requestPort();
  await port.open({ baudRate: 115200 });
  writer = port.writable.getWriter();
  readLoop(port);
  mode = "serial";
  emit("status", mode);
  // Arduino Uno-style boards restart when the port opens; ask what the board found once it's running.
  setTimeout(() => writer?.write(encoder.encode("V\n")).catch(() => {}), 2000);
}

async function readLoop(p) {
  const decoder = new TextDecoderStream();
  p.readable.pipeTo(decoder.writable).catch(() => {});
  const reader = decoder.readable.getReader();
  let line = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      for (const ch of value) {
        if (ch === "\n") {
          const text = line.trim();
          if (text === "P" && pendingPing) pendingPing(performance.now());
          if (text.startsWith("V ")) {
            const [, , version, actuator = "erm"] = text.split(/\s+/);
            board = { version, actuator };
            emit("status", mode);
          }
          line = "";
        } else line += ch;
      }
    }
  } catch {
    // port closed
  }
}

export function useSimulated() {
  disconnect();
  mode = "simulated";
  emit("status", mode);
}

export function usePhone() {
  disconnect();
  mode = "phone";
  emit("status", mode);
}

export async function disconnect() {
  if (writer) {
    try {
      writer.releaseLock();
      await port.close();
    } catch {
      // already closed
    }
  }
  writer = null;
  port = null;
  board = null;
  if (mode !== "none") {
    mode = "none";
    emit("status", mode);
  }
}

// Buzz right now. strength 0-255.
export function buzz(ms = 100, strength = 255) {
  emit("buzz", ms);
  if (mode === "serial" && writer) writer.write(encoder.encode(`B${Math.round(ms)},${Math.round(strength)}\n`));
  else if (mode === "phone") navigator.vibrate(ms);
}

// Round-trip time to the wristband in ms (serial only).
export async function ping() {
  if (mode !== "serial") return null;
  const sent = performance.now();
  const reply = new Promise((resolve) => {
    pendingPing = resolve;
    setTimeout(() => resolve(null), 1000);
  });
  await writer.write(encoder.encode("P\n"));
  const at = await reply;
  pendingPing = null;
  return at == null ? null : at - sent;
}

// Buzz when the audio scheduled at context time t actually reaches the speakers, according to the
// browser, shifted by offsetMs (the correction measured in the Timing Lab). Returns the target time.
export function buzzAtAudioTime(ctx, t, { ms = 100, strength = 255, offsetMs = 0 } = {}) {
  const stamp = ctx.getOutputTimestamp?.();
  let at;
  if (stamp && stamp.performanceTime > 0) at = stamp.performanceTime + (t - stamp.contextTime) * 1000;
  else at = performance.now() + (t - ctx.currentTime) * 1000 + (ctx.outputLatency || 0) * 1000;
  at += offsetMs;
  fireAt(at, () => buzz(ms, strength));
  return at;
}

// Timers can fire several ms late, so wake a little early and wait the last few ms precisely.
function fireAt(time, fn) {
  const early = time - performance.now() - 8;
  const go = () => {
    while (performance.now() < time) {
      // spin for the final few milliseconds
    }
    fn();
  };
  if (early > 0) setTimeout(go, early);
  else go();
}
