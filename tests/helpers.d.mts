import type { Client } from "pg";
export function fixtureCode(): string;
export function assertTestEnvironment(): void;
export function ownerConnection(): Promise<Client>;
export function pdfBytes(label?: string): Buffer<ArrayBuffer>;
export function cleanupFixture(client: Client, code: string): Promise<void>;
