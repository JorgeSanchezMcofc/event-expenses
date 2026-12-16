// Demo data: every name, account and number here is made up. Nothing comes from the real Sheet.
// Shape matches the Sheet tabs that apps-script/Code.gs reads (header row first, then data rows).
(function () {
  var CATS = ['Venue', 'F&B', 'Décor', 'Event Program', 'Event Support Services', 'Entertainment', 'Supplies', 'Marketing',
    'Miscellaneous', 'Photography & Videography', 'Audio/Visual & Technology', 'Print Materials', 'Ticketing & Registration',
    'Speakers & Travel', 'Other'];
  var STATUSES = ['Estimation', 'Quote', 'Pending Approval', 'Approved', 'Invoiced', 'Paid', 'Cancelled'];
  var PAY = ['Check', 'Credit Card', 'ACH', 'Invoice'];
  var REV_CATS = ['Sponsorship', 'Tickets', 'Tables', 'Auctions', 'Other Revenue'];

  // Small seeded random so the demo looks the same on every load.
  var seed = 7;
  function rnd() { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }
  function pick(a) { return a[Math.floor(rnd() * a.length)]; }
  function round(n, step) { return Math.round(n / step) * step; }

  // id, name, expense acct, revenue acct, date (FY 26-27), attendees, expense lines [cat, budget], revenue lines [cat, budget]
  var EVENTS = [
    ['EXPO', 'Business Expo', '50410.00', '40210.00', '2026-11-12', 600,
      [['Venue', 9000], ['F&B', 6500], ['Décor', 2500], ['Audio/Visual & Technology', 4000], ['Marketing', 3000], ['Print Materials', 1500], ['Other', 1000]],
      [['Sponsorship', 30000], ['Tickets', 8000], ['Other Revenue', 2000]]],
    ['MIXER', 'Holiday Mixer', '50420.00', '40220.00', '2026-12-10', 250,
      [['Venue', 3500], ['F&B', 5200], ['Décor', 1800], ['Entertainment', 1500], ['Other', 600]],
      [['Sponsorship', 9000], ['Tickets', 4500]]],
    ['GALA', 'Annual Gala', '50430.00', '40230.00', '2027-02-20', 900,
      [['Venue', 22000], ['F&B', 48000], ['Décor', 9000], ['Entertainment', 7000], ['Audio/Visual & Technology', 8500],
        ['Photography & Videography', 3000], ['Print Materials', 2500], ['Event Program', 4000], ['Other', 2000]],
      [['Sponsorship', 85000], ['Tables', 60000], ['Tickets', 15000], ['Auctions', 12000]]],
    ['GOLF', 'Golf Classic', '50440.00', '40240.00', '2027-04-15', 144,
      [['Venue', 14000], ['F&B', 7000], ['Supplies', 3500], ['Marketing', 2000], ['Ticketing & Registration', 1200], ['Other', 1000]],
      [['Sponsorship', 40000], ['Tables', 18000], ['Other Revenue', 3000]]],
    ['SBWEEK', 'Small Business Week', '50450.00', '40250.00', '2027-05-06', 400,
      [['Venue', 5000], ['F&B', 6000], ['Speakers & Travel', 7500], ['Event Program', 3000], ['Marketing', 2500], ['Other', 800]],
      [['Sponsorship', 22000], ['Tickets', 6000]]],
    ['LUNCH', 'Leadership Luncheon', '50460.00', '40260.00', '2027-08-14', 300,
      [['Venue', 4000], ['F&B', 9500], ['Speakers & Travel', 5000], ['Print Materials', 900], ['Other', 600]],
      [['Sponsorship', 15000], ['Tickets', 9000]]]
  ];

  var VENDORS = {
    'Venue': ['Riverside Convention Center', 'Palm Grove Ballroom', 'Mesa Verde Country Club'],
    'F&B': ['Casa Blanca Catering', 'Valley Fresh Kitchen', 'Sabor Events Co.'],
    'Décor': ['Bloom & Co. Florals', 'Linen Lab Rentals'],
    'Entertainment': ['Mariachi Sol', 'DJ Nova', 'Border Jazz Trio'],
    'Audio/Visual & Technology': ['BrightStage AV', 'SoundWorks Pro'],
    'Photography & Videography': ['Lumen Studio'],
    'Print Materials': ['Ink & Paper Print Shop'],
    'Event Program': ['Program design and production'],
    'Marketing': ['Social ads', 'Radio spots', 'Billboard'],
    'Supplies': ['Office Depot', 'Pro Golf Supply'],
    'Ticketing & Registration': ['Eventbrite fees'],
    'Speakers & Travel': ['Keynote speaker fee', 'Speaker hotel and flights'],
    'Other': ['Contingency', 'Permits and insurance']
  };

  var eventsTab = [['Event ID', 'Event Name', 'Aliases', 'FY', 'Expense Account', 'Revenue Account', 'Event Date', 'Attendees', 'Track', 'Revenue Sheet ID', 'Notes']];
  var catalog = [['FY', 'Event ID', 'Side', 'Account', 'Sub-Account', 'Label', 'Standard Category', 'Official Budget', 'Adjusted Target', 'Adjustment Note']];
  var expenses = [['Expense ID', 'FY', 'Event ID', 'Date', 'Vendor', 'Description', 'Category', 'Account', 'Sub-Account', 'Amount', 'Status',
    'Payment Type', 'PO', 'PO Done', 'Check Done', 'Actual', 'Notes', 'Needs Review']];
  var revenue = [['FY', 'Event ID', 'Level', 'Count', 'Revenue', 'In-Kind', 'Source Sheet ID']];
  var history = [['Event ID', 'FY', 'Type', 'Revenue', 'Expenditures', 'Profit', 'Source']];
  var finance = [['Period', 'FY', 'Months', 'Account', 'Event ID', 'Label', 'Budget', 'YTD', 'Source']];
  var chart = [['Account', 'Name', 'Sub-Accounts']];

  var expId = 0;
  var TODAY = '2026-12-15';

  EVENTS.forEach(function (ev, ei) {
    var id = ev[0], name = ev[1], expAcct = ev[2], revAcct = ev[3], date = ev[4], att = ev[5];
    var expSubs = [], revSubs = [];
    ['26-27', '25-26'].forEach(function (fy) {
      var d = fy === '26-27' ? date : (Number(date.slice(0, 4)) - 1) + date.slice(4);
      eventsTab.push([id, name, '', fy, expAcct, revAcct, d, att, fy === '26-27' ? 'Yes' : 'No', '', '']);
      ev[6].forEach(function (l, i) {
        var sub = ('2' + expAcct.slice(2, 5) + String(i + 1).padStart(2, '0') + (l[0] === 'Other' ? '9' : '1')).slice(0, 7);
        var budget = fy === '26-27' ? l[1] : round(l[1] * 0.92, 100);
        // One adjusted target on the Gala, to show the feature.
        var adj = fy === '26-27' && id === 'GALA' && l[0] === 'F&B' ? 44000 : '';
        var note = adj ? 'Board asked to hold F&B at last year\'s level.' : '';
        catalog.push([fy, id, 'Expense', expAcct, sub, l[0], l[0], budget, adj, note]);
        if (fy === '26-27') expSubs.push(sub + ' ' + name + ' ' + l[0]);
      });
      ev[7].forEach(function (l, i) {
        var sub = ('1' + revAcct.slice(2, 5) + String(i + 1).padStart(2, '0') + '1').slice(0, 7);
        var budget = fy === '26-27' ? l[1] : round(l[1] * 0.9, 100);
        catalog.push([fy, id, 'Revenue', revAcct, sub, l[0], l[0], budget, '', '']);
        if (fy === '26-27') revSubs.push(sub + ' ' + name + ' ' + l[0]);
      });
    });
    chart.push([expAcct, name + ' Expenses', expSubs.join('; ')]);
    chart.push([revAcct, name + ' Revenue', revSubs.join('; ')]);

    // Expenses for FY 26-27. Past events are mostly paid; later ones are still estimates.
    var past = date < TODAY;
    var soon = !past && date < '2027-03-01';
    ev[6].forEach(function (l, i) {
      var sub = ('2' + expAcct.slice(2, 5) + String(i + 1).padStart(2, '0') + (l[0] === 'Other' ? '9' : '1')).slice(0, 7);
      var n = l[1] > 10000 ? 3 : l[1] > 3000 ? 2 : 1;
      var share = 0.75 + rnd() * 0.4; // some lines land over budget
      if (id === 'GALA' && l[0] === 'F&B') share = 1.06;
      for (var k = 0; k < n; k++) {
        var amount = round(l[1] * share / n * (0.85 + rnd() * 0.3), 5);
        var status = past ? pick(['Paid', 'Paid', 'Paid', 'Invoiced']) : soon ? pick(['Approved', 'Quote', 'Pending Approval', 'Invoiced']) : pick(['Estimation', 'Estimation', 'Quote']);
        var day = past ? date : TODAY;
        var po = (status === 'Approved' && rnd() < 0.5) || status === 'Invoiced' || status === 'Paid' ? 'PO-' + (2600 + (++expId)) : '';
        if (!po) ++expId;
        var vendor = pick(VENDORS[l[0]] || ['Local vendor']);
        expenses.push(['EXP-' + String(expId).padStart(4, '0'), '26-27', id, day, vendor, l[0] + ' for ' + name, l[0], expAcct, sub,
          amount, status, status === 'Estimation' ? '' : pick(PAY), po, !!po, status === 'Paid', '', '', false]);
      }
    });
    // One cancelled line and one that needs review, so those screens have something to show.
    if (id === 'GOLF') {
      expenses.push(['EXP-' + String(++expId).padStart(4, '0'), '26-27', id, TODAY, 'Cart rental backup', 'Extra carts (not needed)', 'Supplies', expAcct,
        ('2' + expAcct.slice(2, 5) + '031').slice(0, 7), 900, 'Cancelled', '', '', false, false, '', '', false]);
    }
    if (id === 'SBWEEK') {
      expenses.push(['EXP-' + String(++expId).padStart(4, '0'), '26-27', id, TODAY, 'Swag supplier', 'Tote bags', '', expAcct, '', 1200,
        'Estimation', '', '', false, false, '', 'Review: no category.', true]);
    }

    // Revenue (FY 26-27): past and near events have most of it in; later ones are early.
    var pct = past ? 1.03 : soon ? 0.6 : 0.25;
    ev[7].forEach(function (l) {
      var levels = l[0] === 'Sponsorship' ? ['Title Sponsor', 'Gold Sponsor', 'Silver Sponsor'] : l[0] === 'Tables' ? ['Corporate Table'] :
        l[0] === 'Tickets' ? ['Individual Ticket'] : l[0] === 'Auctions' ? ['Silent Auction'] : ['Vendor Booth'];
      levels.forEach(function (lv, j) {
        var amt = round(l[1] * pct / levels.length * (0.8 + rnd() * 0.4), 50);
        var unit = lv === 'Title Sponsor' ? 10000 : lv === 'Gold Sponsor' ? 5000 : lv === 'Silver Sponsor' ? 2500 : lv === 'Corporate Table' ? 1500 : lv === 'Individual Ticket' ? 75 : 500;
        revenue.push(['26-27', id, lv, Math.max(1, Math.round(amt / unit)), amt, j === 0 && l[0] === 'Sponsorship' ? round(amt * 0.1, 50) : 0, 'manual']);
      });
    });

    // History: three past years of actuals plus this year's budget.
    var expTotal = ev[6].reduce(function (s, l) { return s + l[1]; }, 0);
    var revTotal = ev[7].reduce(function (s, l) { return s + l[1]; }, 0);
    ['23-24', '24-25', '25-26'].forEach(function (fy, j) {
      var f = 0.82 + j * 0.07 + rnd() * 0.05;
      var r = round(revTotal * f * (0.95 + rnd() * 0.1), 100), x = round(expTotal * f, 100);
      history.push([id, fy, 'Actual', r, x, r - x, 'Demo']);
    });
    history.push([id, '26-27', 'Budget', revTotal, expTotal, revTotal - expTotal, 'Demo']);

    // Finance YTD statement through November 2026.
    var finExp = past ? round(expTotal * 0.88, 1) : round(expTotal * 0.08, 1);
    var finRev = past ? round(revTotal * 0.97, 1) : round(revTotal * 0.2, 1);
    finance.push(['2026-11', '26-27', 2, expAcct, id, name + ' Expenses', expTotal, finExp, 'Demo statement']);
    finance.push(['2026-11', '26-27', 2, revAcct, id, name + ' Revenue', revTotal, finRev, 'Demo statement']);
  });

  var config = [['Categories', '', 'Alias', 'Maps to', '', 'Statuses', '', 'Payment Types', '', 'Revenue Categories']];
  var aliases = [['food', 'F&B'], ['catering', 'F&B'], ['av', 'Audio/Visual & Technology'], ['photo', 'Photography & Videography']];
  for (var i = 0; i < Math.max(CATS.length, STATUSES.length); i++) {
    config.push([CATS[i] || '', '', (aliases[i] || [])[0] || '', (aliases[i] || [])[1] || '', '', STATUSES[i] || '', '', PAY[i] || '', '', REV_CATS[i] || '']);
  }

  window.DEMO_SHEET = {
    'Events': eventsTab, 'Catalog': catalog, 'Expenses': expenses, 'Revenue': revenue, 'History': history,
    'Config': config, 'Finance YTD': finance, 'Chart': chart
  };
})();
