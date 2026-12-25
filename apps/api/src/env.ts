import { existsSync, readFileSync } from 'node:fs';
import { validarAmbiente } from './ambiente.js';

// Lê o .env local, se existir. Em produção as variáveis vêm do ambiente da hospedagem.
if (existsSync('.env')) {
  for (const linha of readFileSync('.env', 'utf8').split('\n')) {
    const m = linha.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*"?(.*?)"?\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
}

export const env = validarAmbiente(process.env);
