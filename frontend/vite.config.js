import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
// Node.js backend runs on 5000; /api calls are proxied to it.
export default defineConfig({ plugins:[react()], server:{ proxy:{ '/api':'http://127.0.0.1:5000' } } })
