/**
 * Words for the company pages (/business, /pricing, /book). Kept apart from
 * the checker's strings so the checker doesn't ship them. No compliance
 * claims anywhere: whereleak measures, it doesn't certify.
 */
export const site = {
  lawyer: "whereleak measures how much your location data gives away. It isn't legal advice and doesn't make anything compliant with the DPDP Act or any other law. Have a lawyer review your obligations.",
  bookCta: "Book a check",

  notFound: {
    title: "Page not found",
    headline: "There's nothing at this address.",
    lede: "The link may be old or mistyped. Nothing about you or your files was sent to get here.",
    home: "Check a file",
    business: "For companies",
  },
  pricingCta: "See pricing",

  business: {
    title: "For companies",
    headline: "Your masked location data may still show where your users live.",
    lede: "Delivery, ride, field-staff, fitness and dating apps keep location trails. Removing names doesn't stop a stranger finding a user's home from where their phone spends its nights. whereleak measures how often that works on your data, and which settings fix it.",
    whatTitle: "What a check tells you",
    what: [
      "The share of users whose likely home and workplace can be found within 150 m, by six different attacks.",
      "The same numbers before and after your current masking, so you can see whether it works.",
      "Which settings bring the number down, and how much useful data each one costs you.",
    ],
    howTitle: "How it works",
    how: [
      ["Run it where the data lives", "The open-source command-line tool runs on your own machines. Your users' data doesn't have to leave your servers. We can do it with you on a call."],
      ["Get a short report", "Percentages, per attack and per setting, with the method written out so your engineers can check it. No user's location appears in the report."],
      ["Check again", "Change your masking, then run it again to see the difference."],
    ] as [string, string][],
    whyTitle: "Why it matters",
    why: [
      {
        text: "In a study of 1.5 million people's phone records, four places and times were enough to single out 95% of them.",
        source: "de Montjoye et al., Scientific Reports, 2013",
        href: "https://pmc.ncbi.nlm.nih.gov/articles/PMC3607247",
      },
      {
        text: "Under India's Digital Personal Data Protection Rules, the main duties of companies that handle personal data, including reasonable security safeguards, are reported to start on 13 May 2027.",
        source: "Press Information Bureau, November 2025",
        href: "https://www.pib.gov.in/PressReleasePage.aspx?PRID=2190014&reg=3&lang=2",
      },
    ],
    tryTitle: "Try it first, free",
    try: "The free checker reads CSV files with many users (user_id, timestamp, lat, lng). Try it with the invented 20-user sample: every place in it is a public landmark.",
    trySample: "Download the invented 20-user sample",
    tryChecker: "Open the free checker",
    forTitle: "Who it's for",
    forList: ["Delivery and quick commerce", "Ride-hailing and logistics", "Field-staff and attendance apps", "Fitness and running apps", "Dating and social apps"],
    limitsTitle: "What it can't tell you",
    limits: [
      "It tests the attacks it knows. A cleverer attacker could do better, so a low number is good news, not a guarantee.",
      "It looks at location trails. Other data you hold, like addresses or payment details, isn't part of the test.",
    ],
  },

  pricing: {
    title: "Pricing",
    headline: "Free for people. Paid checks for companies.",
    lede: "Checking your own location history is free and stays free. Companies pay for a check of their users' data.",
    currency: "Prices are in Indian rupees, before any applicable tax.",
    plans: [
      {
        name: "Personal",
        price: "Free",
        per: "always",
        status: "Available now",
        points: [
          "The full report on your own file",
          "A safer copy, attacked to show what still leaks",
          "Points-only maps that work offline",
          "The command-line tool, for one file at a time",
        ],
        note: "Your own basic safety is never behind a payment.",
        cta: { label: "Check a file", href: "/" },
      },
      {
        name: "One-time check",
        price: "₹15,000",
        per: "launch price, first five companies",
        status: "Available now",
        points: [
          "A check of your location data, run on your own machines",
          "A report: share of users whose home and workplace can be found, before and after masking",
          "Recommended settings, with what each costs in useful data",
          "One re-check after you change your masking",
        ],
        note: "After the first five, ₹25,000 to ₹50,000, depending on how much data there is.",
        cta: { label: "Book a check", href: "/book/" },
      },
      {
        name: "Business",
        price: "₹5,000 to ₹20,000",
        per: "a month, planned",
        status: "Not available yet",
        points: [
          "The hosted API: send a dataset, get the leak test back. Only the totals are kept",
          "An audit report for every test",
          "Up to 200 leak tests a month",
        ],
        note: "Built and in testing. Payments are in test mode, so nothing can be bought yet.",
        cta: null,
      },
    ],
    faqTitle: "Questions",
    faq: [
      ["Will there be a paid personal plan?", "Maybe, for extras like a PDF report or comparing files, as a small one-time payment. Never for the report itself, the safer copy or the map."],
      [
        "Could someone get paid features for free?",
        "Anything that runs only in your browser could be unlocked by someone who edits the page's code, because there's no server to check a payment. So we won't sell browser-only features as locked. The paid API checks every request on our server.",
      ],
      [
        "What's free for companies?",
        "The command-line leak test and the GitHub Action are free and open source (AGPL). They run on your own machines, so your data never reaches us. You pay for the hosted API, audit reports and the checks we run with you.",
      ],
      ["Do you see our users' data?", "Not unless you choose to show us. The check is designed to run on your machines."],
      ["Is this a compliance certificate?", "No. It's a measurement you can use as evidence in your own privacy work. Ask a lawyer what the law requires of you."],
    ] as [string, string][],
  },

  book: {
    title: "Book a check",
    headline: "Book a location leak check",
    lede: "Tell us a little about your data. This page writes an email for you to send from your own email app; nothing is sent from this page, and nothing you type here is stored.",
    closed: "Bookings aren't open on this copy of whereleak yet. The form below shows what we'd ask.",
    noData: "Don't attach or paste any location data or user details. We only need to know roughly what you hold.",
    fields: {
      name: "Your name",
      email: "Work email",
      company: "Company",
      role: "Your role",
      kind: "What kind of location data do you hold?",
      kinds: ["Delivery or quick commerce", "Rides or logistics", "Field staff or attendance", "Fitness or sport", "Dating or social", "Something else"],
      users: "Roughly how many users does it cover?",
      sizes: ["Under 10,000", "10,000 to 100,000", "100,000 to 1 million", "Over 1 million", "Not sure"],
      when: "When would you like the check?",
      whens: ["As soon as possible", "Within a month", "Within three months", "Just exploring"],
      notes: "Anything else we should know?",
      right: "This data belongs to our company, or we have the right to have it checked.",
      choose: "Choose one",
    },
    submit: "Write the email",
    readyTitle: "Your email is ready",
    ready: (to: string) => `Open it in your email app, check it, and send it to ${to}. If nothing opens, copy the text below into a new email.`,
    open: "Open in my email app",
    copy: "Copy the text",
    copied: "Copied",
    textLabel: "The email",
    subject: (company: string) => `Location leak check: ${company}`,
    body: (b: { name: string; email: string; company: string; role: string; kind: string; users: string; when: string; notes: string }) =>
      [
        "Hello,",
        "",
        "We'd like to book a whereleak location leak check.",
        "",
        `Name: ${b.name}`,
        `Work email: ${b.email}`,
        `Company: ${b.company}`,
        `Role: ${b.role || "-"}`,
        `Location data: ${b.kind}`,
        `Users covered: ${b.users}`,
        `Timing: ${b.when}`,
        "",
        b.notes ? `Notes: ${b.notes}` : "Notes: -",
        "",
        "We confirm this data belongs to our company, or that we have the right to have it checked.",
        "",
        "Thanks,",
        b.name,
      ].join("\n"),
  },
};

export type SiteStrings = typeof site;
