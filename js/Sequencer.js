/*
Sequencer.js — step sequencer for live playback (JS only, no Python counterpart)

One list of durations sets the time between steps. Any number of named parameter
lists (pitch, cutoff, pan, ...) cycle independently, so lists of different lengths
shift against each other. A negative duration is a rest: parameter lists only
advance on sounding steps (as in Gesture.fromRhythm).

    Max:   const { Sequencer } = require("Sequencer");
    Node:  const { Sequencer } = require("./Sequencer");

    const seq = new Sequencer([1, 1, 0.5, 0.5, 0.25, 0.25, 0.5], {
        pitchHz: [400, 410, 390],
        cutoff: [800, 1200],
    });
    seq.start(e => post(e.durationMs, e.values.pitchHz, e.values.cutoff, "\n"));
    seq.stop();

    // or drive it from the patch, e.g. with [delay]: one step per call
    const e = seq.step();   // { index, durationSec, durationMs, rest, values: { durationMs, pitchHz, cutoff } }
*/

const asList = v => (Array.isArray(v) ? v : v instanceof Set ? [...v] : [v]);

class Sequencer {
    /**
     * durations : step lengths (seconds by default); negative = rest
     * lists     : { name: [values] } — each list cycles on its own
     * options   : timeUnit "seconds" | "beats" | "ms", bpm (for beats),
     *             Task (Max's Task class, if it is not visible as a global)
     */
    constructor(durations = [1], lists = {}, { timeUnit = "seconds", bpm = 60, Task = null } = {}) {
        this.setDurations(durations);
        this.lists = {};
        for (const [name, values] of Object.entries(lists)) this.setList(name, values);
        if (!["seconds", "s", "beats", "b", "ms"].includes(timeUnit)) {
            throw new Error(`Sequencer: timeUnit must be "seconds", "beats" or "ms", got ${timeUnit}`);
        }
        this.timeUnit = timeUnit;
        this.bpm = bpm;
        this.Task = Task ?? (typeof globalThis.Task === "function" ? globalThis.Task : null);
        this.isPlaying = false;
        this._timer = null;
        this.reset();
    }

    setDurations(durations) {
        const d = asList(durations).map(Number);
        if (!d.length || d.some(v => !Number.isFinite(v) || v === 0)) {
            throw new Error(`Sequencer: durations must be non-zero numbers (negative = rest), got [${asList(durations)}]`);
        }
        this.durations = d;
    }

    setList(name, values) {
        const v = asList(values);
        if (!v.length) throw new Error(`Sequencer: list '${name}' is empty`);
        this.lists[name] = v;
    }

    removeList(name) {
        delete this.lists[name];
    }

    /** Back to the first duration and the first value of every list. */
    reset() {
        this.index = 0;   // counts all steps (durations)
        this.sounding = 0;   // counts sounding steps (parameter lists)
    }

    /** One step: returns the event and advances. No timing — use it from [delay], a metro, a loop. */
    step() {
        const raw = this.durations[this.index % this.durations.length];
        const rest = raw < 0;
        const unit = this.timeUnit;
        const durationSec = Math.abs(raw) * (unit === "beats" || unit === "b" ? 60 / this.bpm : unit === "ms" ? 0.001 : 1);
        const values = { durationMs: durationSec * 1000 };   // also on rests
        if (!rest) {
            for (const [name, list] of Object.entries(this.lists)) values[name] = list[this.sounding % list.length];
            this.sounding += 1;
        }
        const event = { index: this.index, durationSec, durationMs: durationSec * 1000, rest, values };
        this.index += 1;
        return event;
    }

    /** Play: calls onStep(event) at every step until stop(). Uses Max's Task, else setTimeout (Node). */
    start(onStep) {
        if (typeof onStep !== "function") throw new Error("Sequencer.start: onStep must be a function");
        if (this.isPlaying) return;
        this.isPlaying = true;
        const tick = () => {
            if (!this.isPlaying) return;
            const e = this.step();
            onStep(e);
            this._wait(e.durationMs, tick);
        };
        if (this.Task) this._task = new this.Task(tick);
        tick();
    }

    stop() {
        this.isPlaying = false;
        if (this._task) this._task.cancel();
        if (this._timer !== null) clearTimeout(this._timer);
        this._timer = null;
    }

    _wait(ms, tick) {
        if (this._task) this._task.schedule(ms);
        else if (typeof setTimeout === "function") this._timer = setTimeout(tick, ms);
        else throw new Error("Sequencer: no Task and no setTimeout - pass { Task: Task } in Max");
    }
}

if (typeof exports !== "undefined") Object.assign(exports, { Sequencer });
