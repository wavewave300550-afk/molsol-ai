// Scripted mock of @minecraft/server-ui: each show() consumes the next queued
// response (or cancels when the queue is empty) and records what was shown.
export const FormCancelationReason = { UserBusy: "UserBusy", UserClosed: "UserClosed" };
export const ui = { queue: [], shown: [] };

class Base {
  constructor(kind) {
    this.kind = kind;
    this.data = { title: "", body: "", buttons: [], toggles: [] };
  }
  title(t) {
    this.data.title = t;
    return this;
  }
  body(t) {
    this.data.body = t;
    return this;
  }
  label() {
    return this;
  }
  header() {
    return this;
  }
  divider() {
    return this;
  }
  async show() {
    ui.shown.push({ kind: this.kind, ...this.data });
    const next = ui.queue.shift();
    if (next === undefined) return { canceled: true, cancelationReason: FormCancelationReason.UserClosed };
    if (typeof next === "function") return next(this.data);
    return { canceled: false, ...next };
  }
}
export class ActionFormData extends Base {
  constructor() {
    super("action");
  }
  button(text, icon) {
    this.data.buttons.push({ text, icon });
    return this;
  }
}
export class MessageFormData extends Base {
  constructor() {
    super("message");
  }
  button1(t) {
    this.data.buttons[0] = { text: t };
    return this;
  }
  button2(t) {
    this.data.buttons[1] = { text: t };
    return this;
  }
}
export class ModalFormData extends Base {
  constructor() {
    super("modal");
  }
  toggle(label, opts) {
    this.data.toggles.push({ label, value: opts?.defaultValue ?? false });
    return this;
  }
  submitButton() {
    return this;
  }
}
