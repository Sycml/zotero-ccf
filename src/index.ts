import { OpenAlexCCFPlugin } from "./zotero/plugin";

const instance = new OpenAlexCCFPlugin();
(Zotero as any).OpenAlexCCF = instance;
