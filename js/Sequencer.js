/*
Sequencer.js — step sequencer for live playback (JS only, no Python counterpart)

All parameters are named lists in one object. The list `duration` (seconds) sets the
time between steps; every other list (pitch, cutoff, pan, ...) cycles independently,
so lists of different lengths shift against each other. A negative duration is a rest:
the other lists only advance on sounding steps (as in Gesture.fromRhythm).

    Max:   const { Sequencer } = require("Sequencer");
    Node:  const { Sequencer } = require("./Sequencer");

    const seq = new Sequencer({
        duration: [1, 1, 0.5, 0.5, 0.25, 0.25, 0.5],
        pitchHz: [400, 410, 390],
        cutoff: [800, 1200],
    });
    seq.start(e => post(e.values.duration, e.values.pitchHz, e.values.cutoff, "\n"));
    seq.stop();

    // or drive it from the patch, e.g. with [delay]: one step per call
    const e = seq.step();   // { index, rest, values: { duration, pitchHz, cutoff } }
*/

const asList = v => (Array.isArray(v) ? v : v instanceof Set ? [...v] : [v]);

// Max's Task class: as a bare name (Max may put it in the module's scope) or on the global object.
// typeof never throws on an undeclared name; null in Node (setTimeout is used there).
const findTask = () => (typeof Task === "function" ? Task
    : typeof globalThis.Task === "function" ? globalThis.Task : null);

class Sequencer {
    /**
     * lists   : { duration: [seconds], name: [values], ... } — each list cycles on its own;
     *           a negative duration is a rest. Without `duration` every step lasts 1.
     * options : timeUnit "seconds" | "beats" (durations in beats, converted with bpm),
     *           bpm, Task (Max's Task class; only needed if findTask() cannot see it)
     */
    constructor(lists = {}, { timeUnit = "seconds", bpm = 60, Task: TaskClass = null } = {}) {
        if (!["seconds", "s", "beats", "b"].includes(timeUnit)) {
            throw new Error(`Sequencer: timeUnit must be "seconds" or "beats", got ${timeUnit}`);
        }
        this.timeUnit = timeUnit;
        this.bpm = bpm;
        this.lists = { duration: [1] };
        for (const [name, values] of Object.entries(lists)) this.setList(name, values);
        this.Task = TaskClass ?? findTask();
        this.isPlaying = false;
        this._timer = null;
        this.reset();
    }

    setList(name, values) {
        let v = asList(values);
        if (!v.length) throw new Error(`Sequencer: list '${name}' is empty`);
        if (name === "duration") {
            v = v.map(Number);
            if (v.some(x => !Number.isFinite(x) || x === 0)) {
                throw new Error(`Sequencer: duration must be non-zero numbers (negative = rest), got [${asList(values)}]`);
            }
        }
        this.lists[name] = v;
    }

    removeList(name) {
        if (name === "duration") throw new Error("Sequencer: the duration list cannot be removed");
        delete this.lists[name];
    }

    /** Back to the first value of every list. */
    reset() {
        this.index = 0;   // counts all steps (duration list)
        this.sounding = 0;   // counts sounding steps (other lists)
    }

    /** One step: returns the event and advances. No timing — use it from [delay], a metro, a loop. */
    step() {
        const d = this.lists.duration;
        const raw = d[this.index % d.length];
        const rest = raw < 0;
        const beats = this.timeUnit === "beats" || this.timeUnit === "b";
        const values = { duration: Math.abs(raw) * (beats ? 60 / this.bpm : 1) };   // seconds, also on rests
        if (!rest) {
            for (const [name, list] of Object.entries(this.lists)) {
                if (name !== "duration") values[name] = list[this.sounding % list.length];
            }
            this.sounding += 1;
        }
        return { index: this.index++, rest, values };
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
            this._wait(e.values.duration * 1000, tick);   // the clock runs in ms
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
