// Language-specific provenance recognition for the local oracle engine.
export const DIRECT_PERSON_PROVENANCE_RE =
  /(?:слов[оауе]\s+(?:человека|владельца|пользователя)|(?:человек|владелец|пользователь)\s+(?:сказал[аи]?|решил[аи]?|отменил[аи]?|подтвердил[аи]?|отказал(?:ся|ась|ись)?|выбрал[аи]?|велел[аи]?|попросил[аи]?|запретил[аи]?|разрешил[аи]?|утвердил[аи]?)|(?:акт(?:ом|а|у|е)?|решени[еяюи]|вол[яеию]|распоряжени[еяюи]|указани[еяюи]|приказ(?:ом|а|у|е)?|санкци[яиюей]|поручени[еяюи]|подтверждени[еяюи]|отказ(?:ом|а|у|е)?|отмен[аыуеой])\s+владельца|в\s+чате\s+сессии|прям[оаяые]+\s+слов[оауе]\s+(?:человека|владельца|пользователя)|(?:owner|human|user)(?:'s)?\s+(?:word|decision|act|will|sanction|approval|instruction)|(?:owner|human|user)\s+(?:said|decided|confirmed|cancelled|canceled|rejected|approved|chose|directed|instructed)|direct\s+(?:human|owner|user)\s+(?:word|turn|decision|chat))/i;
export const HEARSAY_PROVENANCE_RE =
  /(?:пересказ|со\s+слов\s+(?:агента|бота|соседа)|по\s+словам\s+(?:агента|бота|соседа)|second[- ]hand|hearsay|agent\s+paraphrase)/i;
export const PERSONAL_MIND_PROVENANCE = {
  ru: "Слово человека в личной сессии mind",
  en: "Direct human word in personal mind session",
};
