/**
The chat-list folds' barrel. It re-exports `dialogs.ts` so the folder's
imports stay `./state`, and the logic sits in a measured module instead of an
`index.ts` the kit's coverage excludes as a barrel.
*/
export * from './dialogs';
