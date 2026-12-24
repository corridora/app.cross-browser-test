import { mount } from 'svelte';
import App from './App.svelte';
import '@corridora/design-system/styles.css';
mount(App, { target: document.querySelector('#app') });
