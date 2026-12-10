(function (root) {
  var DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  // "Sun 7 Mar 2027" from "2027-03-07"
  function formatDate(iso) {
    var p = iso.split('-');
    var d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
    return DAYS[d.getUTCDay()] + ' ' + d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()] + ' ' + d.getUTCFullYear();
  }

  // "9:30" or "09:30" -> "09:30"
  function formatTime(t) {
    var p = t.split(':');
    return ('0' + p[0]).slice(-2) + ':' + p[1];
  }

  // Wall-clock "YYYY-MM-DD HH:MM" in Europe/Zurich for a Date (no network).
  function zurichStamp(now) {
    var parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Zurich', hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
    }).formatToParts(now);
    var o = {};
    parts.forEach(function (x) { o[x.type] = x.value; });
    return o.year + '-' + o.month + '-' + o.day + ' ' + o.hour + ':' + o.minute;
  }

  // First club day whose end has not passed at `now`, or null.
  function nextClubDay(days, now) {
    var stamp = zurichStamp(now);
    for (var i = 0; i < days.length; i++) {
      if (days[i].date + ' ' + days[i].end > stamp) return days[i];
    }
    return null;
  }

  function nextClubDayText(days, now) {
    var d = nextClubDay(days, now);
    if (!d) return 'The 2027 season is over.';
    return 'Next club day: ' + d.title + ', ' + formatDate(d.date) + ', ' +
      formatTime(d.start) + '-' + formatTime(d.end) + ', ' + d.place;
  }

  // Month number (1-12) of a club day.
  function monthOf(day) { return parseInt(day.date.slice(5, 7), 10); }

  // Days to show for a month value ("all" or "3".."10").
  function filterByMonth(days, month) {
    if (month === 'all' || month === '' || month == null) return days.slice();
    return days.filter(function (d) { return monthOf(d) === Number(month); });
  }

  var api = {
    formatDate: formatDate, formatTime: formatTime, zurichStamp: zurichStamp,
    nextClubDay: nextClubDay, nextClubDayText: nextClubDayText,
    monthOf: monthOf, filterByMonth: filterByMonth
  };
  if (typeof module !== 'undefined') module.exports = api;

  // Browser wiring, only when a page with the list is present.
  if (typeof document !== 'undefined' && root.KITE_CLUB_DAYS && document.getElementById('club-days')) {
    var days = root.KITE_CLUB_DAYS;
    var leaders = root.KITE_CLUB_LEADERS || {};
    var list = document.getElementById('club-days');
    var select = document.getElementById('month');
    var items = [];

    document.getElementById('next-club-day').textContent = nextClubDayText(days, new Date());

    days.forEach(function (d) {
      var li = document.createElement('li');
      li.className = 'club-day';
      var h = document.createElement('h2');
      h.textContent = d.title;
      li.appendChild(h);
      var p = document.createElement('p');
      p.textContent = formatDate(d.date) + ', ' + formatTime(d.start) + '-' + formatTime(d.end) + ', ' + d.place;
      li.appendChild(p);
      if (d.note) {
        var n = document.createElement('p');
        n.textContent = 'Note: ' + d.note;
        li.appendChild(n);
      }
      if (leaders[d.date]) {
        var l = document.createElement('p');
        l.textContent = 'Led by ' + leaders[d.date];
        li.appendChild(l);
      }
      var a = document.createElement('a');
      a.href = 'calendar/' + d.slug + '.ics';
      a.textContent = 'Add to calendar'; a.setAttribute('download', d.slug + '.ics');
      var c = document.createElement('p');
      c.appendChild(a);
      li.appendChild(c);
      list.appendChild(li);
      items.push({ day: d, el: li });
    });

    select.addEventListener('change', function () {
      var shown = filterByMonth(days, select.value);
      items.forEach(function (it) { it.el.hidden = shown.indexOf(it.day) === -1; });
    });
  }
})(typeof window !== 'undefined' ? window : globalThis);
