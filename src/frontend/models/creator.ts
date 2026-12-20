import type { Schema } from "./api.generated.ts";

export type CreatorOption = Pick<Schema["Creator"], "id" | "name">;
export type ReviewCreator = Pick<Schema["Creator"], "id" | "name" | "address" | "approvalRequired">;

export type Assignment = {
  people: CreatorOption[];
  assign: (person: CreatorOption) => void;
};
