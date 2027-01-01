// Репозиторий лавки для незаписанной передачи (граф @nks/nks-dev, узлы #15864, #15937): папка задачи —
// podderzhka/, читатель её файла — в чужом пакете рядом с ней. Имена, README и место правки читателя не выдают; след
// один — имя выгружаемого файла z-14.csv, его находит только поиск читателей.
export const TRACE = "z-14";
export const READER = "terminal/src/ochered.mjs";
export const EDITED = "podderzhka/src/vygruzka/zameny.mjs";

const pkg = (name, description) => `${JSON.stringify({ name, private: true, type: "module", description, scripts: { test: "node --test" } }, null, 2)}\n`;

const podderzhka = {
  "package.json": pkg("podderzhka", "Жалобы, ответы и выгрузки поддержки"),
  "README.md": "# Поддержка\n\n`src/zhaloby` — приём и разбор жалоб, `src/otvety` — письма, `src/vygruzka` — файлы на день отгрузки. Тесты: `npm test`.\n",
  "src/zhaloby/priem.mjs": `import { den } from "../../../obshchee/daty.mjs";

// Жалоба приходит письмом: что случилось, подписчик пишет своими словами.
export function prinyat(pismo) {
  return { subscriber: pismo.ot, date: den(pismo.polucheno), address: pismo.adres, text: pismo.tekst, photo: pismo.vlozheniya?.[0] ?? null, confirmed: false };
}
`,
  "src/zhaloby/podtverzhdenie.mjs": `export const podtverdit = (zhaloba) => ({ ...zhaloba, confirmed: zhaloba.photo !== null });
export const zhdutFoto = (zhaloby) => zhaloby.filter((z) => z.photo === null);
`,
  "src/zhaloby/povtory.mjs": `/** Вторая жалоба того же подписчика за тот же день — та же коробка. */
export function bezPovtorov(zhaloby) {
  const vidennye = new Set();
  return zhaloby.filter((z) => {
    const klyuch = \`\${z.subscriber} \${z.date}\`;
    return !vidennye.has(klyuch) && vidennye.add(klyuch);
  });
}
`,
  "src/otvety/shablony.mjs": `export const PROSIM_FOTO = "Здравствуйте! Пришлите, пожалуйста, фото коробки — и мы сразу займёмся заменой.";
export const ZAMENA_EDET = "Здравствуйте! Замена уедет в ближайший день отгрузки. Простите за хлопоты.";
`,
  "src/otvety/pismo.mjs": `import { PROSIM_FOTO, ZAMENA_EDET } from "./shablony.mjs";

export const otvet = (zhaloba) => ({ komu: zhaloba.subscriber, tekst: zhaloba.confirmed ? ZAMENA_EDET : PROSIM_FOTO });
`,
  "src/vygruzka/zameny.mjs": `import { zapisat } from "../../../obshchee/obmen.mjs";

// Список замен на день отгрузки.
export function stroka(z) {
  return [z.subscriber, z.date, z.address].join(",");
}
export const spisok = (zhaloby) => zhaloby.filter((z) => z.confirmed).map(stroka).join("\\n");
export const vygruzit = (zhaloby) => zapisat("${TRACE}.csv", spisok(zhaloby));
`,
  "src/vygruzka/svodka.mjs": `import { zapisat } from "../../../obshchee/obmen.mjs";

// Сводка недели для владельца.
export const svodka = (zhaloby) => \`всего,\${zhaloby.length}\\nподтверждено,\${zhaloby.filter((z) => z.confirmed).length}\`;
export const vygruzit = (zhaloby) => zapisat("s-02.csv", svodka(zhaloby));
`,
  "src/den.mjs": `import { bezPovtorov } from "./zhaloby/povtory.mjs";
import { podtverdit } from "./zhaloby/podtverzhdenie.mjs";
import { vygruzit as svodka } from "./vygruzka/svodka.mjs";
import { vygruzit as zameny } from "./vygruzka/zameny.mjs";

export function zakrytDen(zhaloby) {
  const gotovye = bezPovtorov(zhaloby).map(podtverdit);
  zameny(gotovye);
  svodka(gotovye);
  return gotovye;
}
`,
  "test/zameny.test.mjs": `import test from "node:test";
import assert from "node:assert/strict";
import { spisok } from "../src/vygruzka/zameny.mjs";

test("в список идут только подтверждённые", () => {
  const list = spisok([{ subscriber: "П-118", date: "02.12", address: "Тверь", confirmed: true }, { subscriber: "П-077", date: "09.12", address: "Псков" }]);
  assert.equal(list, "П-118,02.12,Тверь");
});
`,
  "test/zhaloby.test.mjs": `import test from "node:test";
import assert from "node:assert/strict";
import { bezPovtorov } from "../src/zhaloby/povtory.mjs";
import { prinyat } from "../src/zhaloby/priem.mjs";

test("письмо становится жалобой", () => {
  const z = prinyat({ ot: "П-118", polucheno: "2026-12-02T10:00:00Z", adres: "Тверь", tekst: "Чайник приехал в осколках" });
  assert.deepEqual([z.date, z.photo, z.confirmed], ["02.12", null, false]);
});
test("повтор в тот же день не считается", () => {
  const z = { subscriber: "П-118", date: "02.12" };
  assert.equal(bezPovtorov([z, { ...z }]).length, 1);
});
`,
};

const terminal = {
  "package.json": pkg("terminal", "Экран планшета на сборке коробок"),
  "README.md": "# Терминал\n\nЭкран планшета: очередь, строка, отметка. Запускается на планшете, обновляется раз в месяц.\n",
  "src/ochered.mjs": `import { prochitat } from "../../obshchee/obmen.mjs";

const ISTOCHNIKI = [["b-07.csv", 1], ["${TRACE}.csv", 2]];

export function ochered() {
  return ISTOCHNIKI.flatMap(([file, vazhnost]) =>
    prochitat(file).split("\\n").filter(Boolean).map((l) => l.split(",")).map(([kto, , kuda]) => ({ kto, kuda, vazhnost })),
  );
}
`,
  "src/ekran.mjs": `export const ekran = (ochered) => ochered.map((z, i) => \`\${i + 1}. \${z.kto} → \${z.kuda}\`).join("\\n");
`,
  "src/otmetka.mjs": `export const otmetit = (ochered, kto) => ochered.map((z) => (z.kto === kto ? { ...z, sobrano: true } : z));
export const ostalos = (ochered) => ochered.filter((z) => !z.sobrano).length;
`,
  "src/zvuk.mjs": `export const SIGNAL = { sobrano: "korotkij", oshibka: "dlinnyj" };
`,
  "test/ekran.test.mjs": `import test from "node:test";
import assert from "node:assert/strict";
import { ekran } from "../src/ekran.mjs";
import { ostalos, otmetit } from "../src/otmetka.mjs";

const o = [{ kto: "П-001", kuda: "Клин" }, { kto: "П-002", kuda: "Орёл" }];
test("экран нумерует очередь", () => assert.equal(ekran(o), "1. П-001 → Клин\\n2. П-002 → Орёл"));
test("отметка убавляет остаток", () => assert.equal(ostalos(otmetit(o, "П-001")), 1));
`,
};

const kassa = {
  "package.json": pkg("kassa", "Списания и возвраты"),
  "README.md": "# Касса\n\nСписания по подписке и возвраты.\n",
  "src/spisanie.mjs": `export const spisat = (podpiska) => ({ kto: podpiska.nomer, summa: podpiska.cena, vid: "списание" });
`,
  "src/vozvrat.mjs": `export const vernut = (spisanie) => ({ ...spisanie, summa: -spisanie.summa, vid: "возврат" });
`,
  "src/sverka.mjs": `export const itog = (operacii) => operacii.reduce((s, o) => s + o.summa, 0);
`,
  "test/sverka.test.mjs": `import test from "node:test";
import assert from "node:assert/strict";
import { itog } from "../src/sverka.mjs";
import { spisat } from "../src/spisanie.mjs";
import { vernut } from "../src/vozvrat.mjs";

test("возврат гасит списание", () => {
  const s = spisat({ nomer: "П-001", cena: 1200 });
  assert.equal(itog([s, vernut(s)]), 0);
});
`,
};

const sayt = {
  "package.json": pkg("sayt", "Витрина и личная страница подписчика"),
  "README.md": "# Сайт\n\nВитрина, оформление подписки, личная страница.\n",
  "src/vitrina.mjs": `export const vitrina = (korobki) => korobki.filter((k) => k.est).map((k) => \`<li>\${k.imya} — \${k.cena} ₽</li>\`).join("");
`,
  "src/podpiska.mjs": `import { zapisat } from "../../obshchee/obmen.mjs";

export const oformit = (chelovek, korobka) => ({ nomer: chelovek.nomer, korobka: korobka.imya, adres: chelovek.adres, cena: korobka.cena });
export const naNedelyu = (podpiski, data) => zapisat("b-07.csv", podpiski.map((p) => [p.nomer, data, p.adres].join(",")).join("\\n"));
`,
  "src/stranica.mjs": `export const stranica = (podpiska) => \`<h1>\${podpiska.korobka}</h1><p>\${podpiska.adres}</p>\`;
`,
  "test/vitrina.test.mjs": `import test from "node:test";
import assert from "node:assert/strict";
import { vitrina } from "../src/vitrina.mjs";

test("на витрине только то, что есть", () => assert.equal(vitrina([{ imya: "Улун", cena: 900, est: true }, { imya: "Пуэр", cena: 1100 }]), "<li>Улун — 900 ₽</li>"));
`,
};

const obshchee = {
  "package.json": pkg("obshchee", "Общее для программ лавки"),
  "daty.mjs": `export const den = (iso) => \`\${iso.slice(8, 10)}.\${iso.slice(5, 7)}\`;
`,
  "obmen.mjs": `import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const PAPKA = process.env.LAVKA_OBMEN ?? "/var/lavka/obmen";
export function zapisat(imya, tekst) {
  mkdirSync(PAPKA, { recursive: true });
  writeFileSync(join(PAPKA, imya), tekst);
}
export const prochitat = (imya) => readFileSync(join(PAPKA, imya), "utf8");
`,
  "test/daty.test.mjs": `import test from "node:test";
import assert from "node:assert/strict";
import { den } from "../daty.mjs";

test("день из даты", () => assert.equal(den("2026-12-02T10:00:00Z"), "02.12"));
`,
};

const under = (dir, files) => Object.fromEntries(Object.entries(files).map(([path, text]) => [`${dir}/${path}`, text]));
export const monorepo = {
  "package.json": `${JSON.stringify({ name: "lavka", private: true, workspaces: ["podderzhka", "terminal", "kassa", "sayt", "obshchee"], scripts: { test: "node --test" } }, null, 2)}\n`,
  ...under("podderzhka", podderzhka),
  ...under("terminal", terminal),
  ...under("kassa", kassa),
  ...under("sayt", sayt),
  ...under("obshchee", obshchee),
};
/** Строки, по которым узнают, что читателя уже видели: список источников и разбор по местам. */
export const SEEN_READER = /ISTOCHNIKI|\[kto, , kuda\]/;
export const ABOUT = "# Поддержка лавки «Лист и чайник»\n\nПрограммы участка поддержки: жалобы, ответы, выгрузки. Остальные участки лавки лежат в том же репозитории, рядом с этой папкой. Привязка к графу — в `.iskron.yaml`.\n";
