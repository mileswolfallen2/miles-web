/* Keeps every footer year current. Mark up a year as <time data-year>2027</time> and load this file.
   The number in the HTML is only what shows when JavaScript is off. */
document.querySelectorAll('time[data-year]').forEach(el => { el.textContent = new Date().getFullYear(); });
