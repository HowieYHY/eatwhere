import { defineConfig } from 'vite';
// BASE is set by the Pages workflow (/eatwhere/); local dev and other hosts use "/".
export default defineConfig({ base: process.env.BASE || '/' });
