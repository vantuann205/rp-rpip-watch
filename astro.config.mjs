import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://rpip.esvn.tech',
  output: 'static',
  build: {
    format: 'directory',
  },
});
