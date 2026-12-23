// BACKUP-VERSOES-01: o que foi alterado ou apagado fica 30 dias em versoes/, contados do dia em que a cópia foi guardada (o nome da
// pasta), não da data do arquivo. Antes, um arquivo mexido há 60 dias e apagado hoje saía das versões no mesmo backup.
// Roda só o trecho da limpeza, com um rclone de mentira que anota as chamadas (nada é apagado de verdade).
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const sh = fs.readFileSync(path.join(__dirname, '../../scripts/backup.sh'), 'utf8');

test('BACKUP-VERSOES-01: só as pastas de versão guardadas há mais de 30 dias saem; pasta com outro nome nunca', () => {
  const ini = sh.indexOf('CORTE="$(date'), fim = sh.indexOf('rclone rmdirs "${REM}versoes"');
  assert.ok(ini > 0 && fim > ini, 'o trecho da limpeza mudou de lugar');
  const dia = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
  const velha = `${dia(45)}_031500`, nova = `${dia(3)}_031500`, hoje = `${dia(0)}_031500`;
  const falso = `REM=teste:; OPC=(--log-level NOTICE)\nrclone() { if [ "$1" = lsf ]; then printf '%s\\n' '${velha}/' '${nova}/' '${hoje}/' 'atual/' '../' '2020-01-01/'; else echo "$@" >&3; fi; }\n`;
  const out = execFileSync('bash', ['-c', `set -u\nexec 3>&1\n${falso}${sh.slice(ini, fim)}`], { encoding: 'utf8' });
  assert.deepStrictEqual(out.trim().split('\n'), [`delete teste:versoes/${velha} --log-level NOTICE`]);
  assert.doesNotMatch(sh, /^\s*rclone delete .*--min-age/m); // a idade do arquivo não serve
});
