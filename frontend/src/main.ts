import './index.css'
import { bootstrapTheme } from './lib/theme'
import { createApp } from 'vue'
import App from './App.vue'

bootstrapTheme()

createApp(App).mount('#root')