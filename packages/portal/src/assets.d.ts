// The prebuilt bundles have no types; the pages declare the globals that they use.
declare module '*.js?url' {
  const url: string;
  export default url;
}
