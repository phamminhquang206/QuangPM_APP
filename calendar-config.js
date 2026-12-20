// Only configured app origins use the live Worker. Emulator previews stay isolated.
window.FLOWHUB_CALENDAR_URL = ['https://phamminhquang206.github.io','http://localhost:5190'].includes(location.origin)
    ? 'https://flowhub-reminders.market-e57f35bd.workers.dev/calendar' : '';
