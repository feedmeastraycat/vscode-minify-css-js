declare module "postcss-import" {
  import { PluginCreator } from "postcss";
  const plugin: PluginCreator<unknown>;
  export default plugin;
}
