// The Bedrock script runtime provides `console`, but there is no DOM/Node lib to declare it.
declare const console: {
    log(...args: unknown[]): void;
    info(...args: unknown[]): void;
    warn(...args: unknown[]): void;
    error(...args: unknown[]): void;
};
