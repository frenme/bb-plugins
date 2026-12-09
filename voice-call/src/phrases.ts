// Lowercase letters and digits only, so spoken and heard text compare equal.
export const normalize = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

// Sounds a recognizer invents from breath or noise.
const FILLER = /^(?:um+|uh+|uhm|hm+|mm+|mhm|ah+|eh+|er+|oh+|äh+|ähm|euh|эм+|э+|ну|ага|угу|хм+|м+|ой|ах|ох)$/u;

export const isFiller = (heard: string): boolean => FILLER.test(normalize(heard));

const JOINING_WORDS = [
  "and|but|or|so|because|if|then",
  "и|но|а|или|что|чтобы|потому что|если|тогда",
  "і|та|але|або|бо|щоб|якщо|тоді",
  "und|aber|oder|weil|dass|wenn|dann",
  "et|mais|ou|parce que|que|si|alors",
  "y|pero|o|porque|que|si|entonces",
  "e|ma|o|perché|che|se|allora|mas|ou|porque|se|então",
  "i|ale|lub|bo|że|jeśli|a|nebo|protože|že|pokud",
  "en|maar|of|omdat|dat|als|och|men|eller|för att|att|om",
].join("|");

const UNFINISHED = new RegExp(`(?:[,\\-—…]|(?<!\\p{L})(?:${JOINING_WORDS})\\s*)\\s*$`, "iu");

// A trailing comma, dash or joining word means the speaker is not done.
export const isUnfinished = (text: string): boolean => UNFINISHED.test(text);
