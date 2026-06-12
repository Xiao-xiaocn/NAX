import { createApp } from 'vue'
import App from './App.vue'
import router from './router'
import './style.css'

const app = createApp(App)
app.use(router)
app.mount('#app')

// Bridge background can be cleared now — theme CSS has loaded.
// initial-loading stays; App.vue onMounted will remove it after data loads.
document.documentElement.style.backgroundColor = ''
