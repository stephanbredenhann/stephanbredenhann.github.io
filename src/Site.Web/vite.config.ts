import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// .NET serves the pages; Vite only turns src/ into files with a hash in their name, plus a manifest saying which is which.
export default defineConfig({
    plugins: [react()],
    build: {
        outDir: '../Site.Api/wwwroot',
        emptyOutDir: true,
        manifest: true,
        rollupOptions: { input: ['src/site.ts', 'src/pulse.ts', 'src/heli/heli.ts', 'src/wing/wing.ts', 'src/wing/guide.ts', 'src/admin/main.tsx'] },
    },
    test: { include: ['src/**/*.test.ts'] },
});
