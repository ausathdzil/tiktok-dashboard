import { z } from "zod";

export const MIN_PASSWORD_LENGTH = 8;

export const newPasswordSchema = z
  .string()
  .min(
    MIN_PASSWORD_LENGTH,
    `Password baru minimal ${MIN_PASSWORD_LENGTH} karakter`
  );

export function isPasswordLengthValid(pw: string): boolean {
  return pw.length >= MIN_PASSWORD_LENGTH;
}
