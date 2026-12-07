import type { AppLocale } from "@contracts/api";
import type { zhCN } from "./locales/zh-CN";

export type { AppLocale };
export type TranslationKey = keyof typeof zhCN;
export type TranslationParams = Record<string, string | number>;
export type TranslationDictionary = Record<TranslationKey, string>;
export type TranslateFn = (
  key: TranslationKey,
  params?: TranslationParams,
) => string;
