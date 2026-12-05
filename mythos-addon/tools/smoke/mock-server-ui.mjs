// Scripted @minecraft/server-ui: forms validate their text and icons, and answer from a queue.
const DATA = globalThis.__MYTHOS_DATA;
const server = await import("@minecraft/server");
const issue = (m) => {
  if (!server.__issues.includes(m)) server.__issues.push(m);
};

export const FormCancelationReason = { UserBusy: "UserBusy", UserClosed: "UserClosed" };
export const __answers = [];
export const __shown = [];

function checkIcon(icon) {
  if (icon && !DATA.textures.includes(icon)) issue(`form icon ${icon} missing`);
}
function text(where, m) {
  server.__checkText(where, m);
}

class Form {
  constructor(kind) {
    this.kind = kind;
    this.items = [];
  }
  title(t) {
    this._title = t;
    return this;
  }
  body(t) {
    this._body = t;
    return this;
  }
  async show(player) {
    __shown.push({ kind: this.kind, title: server.__flatten(this._title ?? ""), items: this.items, player });
    for (const it of [this._title, this._body, ...this.items.map((i) => i.label)]) if (it) text(this.kind, it);
    const a = __answers.shift();
    if (a === undefined) return { canceled: true, cancelationReason: FormCancelationReason.UserClosed };
    return a;
  }
}

export class ActionFormData extends Form {
  constructor() {
    super("action");
  }
  button(label, icon) {
    checkIcon(icon);
    this.items.push({ label, icon });
    return this;
  }
}

export class ModalFormData extends Form {
  constructor() {
    super("modal");
  }
  dropdown(label, options, o) {
    if (o && (o.defaultValueIndex < 0 || o.defaultValueIndex >= options.length)) issue("dropdown default out of range");
    for (const opt of options) text("dropdown option", opt);
    this.items.push({ label, options });
    return this;
  }
  toggle(label, o) {
    if (o?.defaultValue !== undefined && typeof o.defaultValue !== "boolean") issue("toggle default must be boolean");
    this.items.push({ label });
    return this;
  }
  submitButton(label) {
    this.items.push({ label });
    return this;
  }
}
