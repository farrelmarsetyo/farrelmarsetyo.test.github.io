// Tells TypeScript what `import site from 'virtual:site-content'` gives:
// the content of my-site/, prepared by tools/content/vitePlugin.ts.
declare module 'virtual:site-content' {
  const site: import('./types').SiteContent;
  export default site;
}
