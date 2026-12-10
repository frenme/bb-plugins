import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { MIN_UTTERANCE_FRAMES, SpeechDetector, type DetectorEvent, type FrameContext } from "../src/detector.ts";

const QUIET = 0.001;
const LOUD = 0.2;
const listening: FrameContext = { speaking: false, guarded: false, pauseFrames: 10, interrupting: "normal" };

let taken: number[] | null = null;

// Feed levels like the call does, taking the utterance as soon as it ends.
function run(detector: SpeechDetector<number>, levels: number[], context: FrameContext = listening) {
  const events: [number, DetectorEvent][] = [];
  levels.forEach((level, index) => {
    const event = detector.push(index, level, context);
    if (event) events.push([index, event]);
    if (event === "ended") taken = detector.take()?.frames ?? null;
  });
  return events;
}

beforeEach(() => {
  taken = null;
});

const repeat = (level: number, count: number) => new Array<number>(count).fill(level);

test("speech starts after a short loud run and ends after the pause", () => {
  const detector = new SpeechDetector<number>();
  const events = run(detector, [...repeat(QUIET, 20), ...repeat(LOUD, 30), ...repeat(QUIET, 15)]);
  assert.deepEqual(events, [
    [24, "started"],
    [59, "ended"],
  ]);
  const frames = taken;
  assert.ok(frames);
  assert.ok(frames.includes(20), "keeps the start of the word from the pre-roll");
  assert.equal(frames.at(-1), 59);
});

test("a click too short to be speech is dropped", () => {
  const detector = new SpeechDetector<number>();
  run(detector, [...repeat(QUIET, 20), ...repeat(LOUD, 6), ...repeat(QUIET, 15)]);
  assert.equal(taken, null);
});

test("steady background noise raises the bar instead of starting speech", () => {
  const detector = new SpeechDetector<number>();
  assert.deepEqual(run(detector, repeat(0.012, 200)), []);
});

test("nothing starts during the echo guard", () => {
  const detector = new SpeechDetector<number>();
  assert.deepEqual(run(detector, repeat(LOUD, 30), { ...listening, guarded: true }), []);
});

test("interrupting a reply needs a louder, longer voice", () => {
  const speaking = { ...listening, speaking: true };
  const quietVoice = new SpeechDetector<number>();
  run(quietVoice, repeat(QUIET, 20), listening);
  assert.deepEqual(run(quietVoice, repeat(0.02, 40), speaking), []);

  const normal = new SpeechDetector<number>();
  run(normal, repeat(QUIET, 20), listening);
  assert.deepEqual(run(normal, repeat(LOUD, 12), speaking)[0], [9, "started"]);

  const sensitive = new SpeechDetector<number>();
  run(sensitive, repeat(QUIET, 20), listening);
  assert.deepEqual(run(sensitive, repeat(LOUD, 12), { ...speaking, interrupting: "sensitive" })[0], [5, "started"]);
});

test("interrupting can be switched off", () => {
  const detector = new SpeechDetector<number>();
  assert.deepEqual(run(detector, repeat(1, 50), { ...listening, speaking: true, interrupting: "off" }), []);
});

test("a held key records everything, however quiet", () => {
  const detector = new SpeechDetector<number>();
  detector.begin();
  for (let i = 0; i < 20; i++) detector.append(i);
  assert.deepEqual(detector.take()?.frames, [...Array(20).keys()]);
  assert.equal(detector.take(), null, "taken once");
});

test("a tap of the key shorter than Parakeet's minimum is dropped", () => {
  const detector = new SpeechDetector<number>();
  detector.begin();
  for (let i = 0; i < MIN_UTTERANCE_FRAMES - 1; i++) detector.append(i);
  assert.equal(detector.take(), null);
});

test("peek, speech and silence describe the utterance in progress", () => {
  const detector = new SpeechDetector<number>();
  run(detector, [...repeat(QUIET, 20), ...repeat(LOUD, 30), ...repeat(QUIET, 4)]);
  assert.equal(detector.silence, 4);
  const speech = detector.speech;
  assert.ok(speech >= 30);
  const snapshot = detector.peek();
  assert.ok(snapshot && snapshot.at(-1) === 53);
  detector.push(54, QUIET, listening);
  assert.equal(detector.speech, speech, "silence adds no speech");
  detector.push(55, LOUD, listening);
  assert.equal(detector.silence, 0);
  assert.equal(detector.speech, speech + 1);
});

test("peek returns nothing before there is enough speech", () => {
  const detector = new SpeechDetector<number>();
  assert.equal(detector.peek(), null);
  run(detector, [...repeat(QUIET, 20), ...repeat(LOUD, 6)]);
  assert.equal(detector.peek(), null);
});
