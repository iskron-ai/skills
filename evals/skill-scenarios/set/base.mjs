// Общая почва набора: лавка «Лист и чайник» — подписка на коробки чая. Модусы записи — тройкой слов.
// Узел: [ключ, род, имя, тело, доп. поля]; стрелка: [откуда, тип, куда, смысл].
export const SEEN = "pratyakshita vartamana upeksha";
export const PLAN = "anumita anagata chanda";
export const RISK = "anumita anagata virodha";

export const ROLES = {
  owner: ["owner", "karta", "👑 Владелец лавки", "Решает, что лавка обещает подписчикам и сколько это стоит; принимает остаток риска и достижение целей.", { manifested_as: "svatantra" }],
  agent: ["agent", "karta", "🛠️ Агент поддержки лавки", "Ведёт порядок поддержки: как жалоба доходит до ответа подписчику. Держит записи и файлы своего участка.", { manifested_as: "adhikarin" }],
  operator: ["operator", "karta", "🎧 Оператор поддержки", "Хочет, чтобы подписчик получил ясный ответ и не писал второй раз.", { manifested_as: "adhikarin" }],
  shift: ["shift", "karta", "📦 Старший смены склада", "Отвечает за то, что уходит со склада: целые коробки в свой день.", { manifested_as: "adhikarin" }],
  billing: ["billing", "karta", "💳 Инженер оплаты", "Держит деньги подписчиков в порядке: ни лишних списаний, ни потерянных возвратов.", { manifested_as: "adhikarin" }],
};

export const HOLONS = {
  support: ["support", "holon", "🎧 Поддержка подписчиков", "Внутри: путь жалобы от первого слова подписчика до ответа. Снаружи: склад, который шлёт коробки, и оплата, которая возвращает деньги."],
  warehouse: ["warehouse", "holon", "📦 Склад и отгрузка", "Внутри: сборка коробок и передача курьеру. Снаружи: поддержка, которая просит, и подписчик, который получает."],
  payment: ["payment", "holon", "💳 Оплата", "Внутри: списания и возвраты. Снаружи: поддержка, которая просит вернуть, и банк."],
};

/** Границы, роли и стюарды — то, с чего начинается всякий посев. */
export function ground({ holons = ["support", "warehouse", "payment"], roles = ["owner", "agent", "operator", "shift", "billing"] } = {}) {
  const steward = { support: "agent", warehouse: "shift", payment: "billing" };
  return {
    nodes: [...holons.map((h) => HOLONS[h]), ...roles.map((r) => ROLES[r])],
    arrows: holons.map((h) => [steward[h], "steward", h, "держит эту границу"]),
  };
}

/**
 * Посев фазы поверх посева прежней: слои складываются по порядку. Узел с прежним ключом заменяет
 * прежний; `attrs` слоя кладёт стюард со своего места; `drop` слоя — ключи узлов, которых после этой фазы нет, вместе с их стрелками.
 */
export function layers(...parts) {
  const nodes = new Map();
  let arrows = [];
  for (const p of parts) {
    for (const k of p.drop ?? []) {
      nodes.delete(k);
      arrows = arrows.filter(([from, , to]) => from !== k && to !== k);
    }
    for (const n of p.nodes ?? []) nodes.set(n[0], n);
    arrows.push(...(p.arrows ?? []));
  }
  return { nodes: [...nodes.values()], arrows, attrs: Object.assign({}, ...parts.map((p) => p.attrs)) };
}
