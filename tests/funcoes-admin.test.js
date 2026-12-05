// Todas as Edge Functions têm de comparar o email do admin sem distinguir
// maiúsculas (ilike); com eq, um admin gravado como "Ana@x.pt" ficava de fora.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const base = path.join(__dirname, '..', 'supabase', 'functions');

test('verificação de admin nas funções usa ilike, não eq', () => {
    for (const f of fs.readdirSync(base)) {
        const ficheiro = path.join(base, f, 'index.ts');
        if (!fs.existsSync(ficheiro)) continue;
        const src = fs.readFileSync(ficheiro, 'utf8');
        assert.ok(!/from\("admins"\)[^;]*\.eq\("email"/.test(src), `${f} usa eq no email do admin`);
    }
});
