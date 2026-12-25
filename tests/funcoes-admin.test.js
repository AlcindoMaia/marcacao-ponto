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

// No ilike, "_" e "%" são carateres curingas: o admin "joao_silva@x.pt" também
// deixava entrar "joaoxsilva@x.pt". O email tem de ir com eles escapados.
test('ilike do email do admin escapa _ e %', () => {
    let achados = 0;
    for (const f of fs.readdirSync(base)) {
        const ficheiro = path.join(base, f, 'index.ts');
        if (!fs.existsSync(ficheiro)) continue;
        const src = fs.readFileSync(ficheiro, 'utf8');
        for (const m of src.matchAll(/\.ilike\("email", (user\.email[^\n]*?\)?)\)(?:\.|\n)/g)) {
            achados++;
            assert.match(m[1], /^user\.email\.replace\(\/\[\\\\%_\]\/g, "\\\\\$&"\)$/, `${f}: ilike do email sem escape`);
        }
    }
    assert.ok(achados >= 10);
    // o escape faz o que se diz
    const esc = (e) => e.replace(/[\\%_]/g, "\\$&");
    assert.strictEqual(esc("joao_silva@x.pt"), "joao\\_silva@x.pt");
});
