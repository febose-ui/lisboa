export function parsePort(value: string | number | undefined | null, fallback?: number): number;
export function previewHost(env?: NodeJS.ProcessEnv): string;
export function previewPort(env?: NodeJS.ProcessEnv): number;
export function hostForUrl(host: string): string;
export function previewOrigin(env?: NodeJS.ProcessEnv): string;
export function previewServerOptions(env?: NodeJS.ProcessEnv): {
  host: string;
  port: number;
  strictPort: boolean;
};
export function websocketPattern(origin?: string): string;
export function portFree(port: number, host?: string): Promise<boolean>;
export function findFreePort(preferred?: number, host?: string, attempts?: number): Promise<number>;
