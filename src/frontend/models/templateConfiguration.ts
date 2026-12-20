import type { Schema } from "./api.generated.ts";

export type InquiryLayout = Schema["Layout"];
export type Mapping = Record<string, Schema["MappingEntry"]>;
export type TemplateConfiguration = Schema["Configuration"];
export type TemplatePreview = Schema["Preview"];
