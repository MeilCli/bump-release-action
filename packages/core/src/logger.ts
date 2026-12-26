export interface Logger {
    info(message: string): void;
    warning(message: string): void;
    error(message: string): void;
}

export const consoleLogger: Logger = {
    info: (message: string) => {
        console.log(message);
    },
    warning: (message: string) => {
        console.warn(message);
    },
    error: (message: string) => {
        console.error(message);
    },
};

export const noopLogger: Logger = {
    info: () => {},
    warning: () => {},
    error: () => {},
};
