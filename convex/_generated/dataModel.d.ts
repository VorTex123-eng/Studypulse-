// Placeholder until `npx convex dev` or `npx convex codegen` runs against
// the separate StudyPulse Convex project and regenerates exact types.
export type Id<TableName extends string = string> = string & { __tableName?: TableName };
export type Doc<TableName extends string = string> = Record<string, any> & {
  _id: Id<TableName>;
  _creationTime: number;
};
export type TableNames = string;
export type DataModel = Record<string, { document: Doc; fieldPaths: string; indexes: Record<string, string[]>; searchIndexes: Record<string, never>; vectorIndexes: Record<string, never> }>;
