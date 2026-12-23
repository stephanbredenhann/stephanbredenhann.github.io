namespace Site;

public sealed record Link(string Text, string Url);
/// <summary>One screen on the homepage. Shape is what the figure becomes; the names are in Site.Web/src/figure/shapes.ts.</summary>
public sealed record Project(string Id, string Shape, string Name, string Lead, string More, string[] Made, Link[] Links)
{
    /// <summary>GitHub repositories that are not public. Visitors can ask for access.</summary>
    public string[] Private { get; init; } = [];
}
public sealed record Chapter(string When, string What, string Where, string[] Text, Link[]? Links = null);

/// <summary>The small apps served next to the site. Their own files stay untouched; Head.Inject adds what search engines need. Rendered means: one of our own pages.</summary>
public sealed record Tool(string Path, string Name, string Category, string Title, string Description, bool Hidden = false, bool Rendered = false)
{
    public string Slug => Path.Trim('/');
}

/// <summary>What the homepage says. Edit it here.</summary>
public static class Content
{
    const string Repo = "https://github.com/stephanbredenhann";
    const string Source = $"{Repo}/stephanbredenhann.github.io/tree/main/src/Site.Web/public";

    public static readonly Project[] Work =
    [
        new("road-paving", "road", "Community Road Paving Crowdfunding Platform",
            "Residents pave a road together, one square metre at a time.",
            "They buy 1 m² sections on an interactive map and follow construction as it happens. It began as a proof of concept and now pays for a real road.",
            ["Angular", "TypeScript", ".NET Core", "C#", "Azure"],
            [new("Open the app", "https://bou.orania.co.za/")]) { Private = ["stephanbredenhann/Diamant-Laan-Projek"] },
        new("inppms", "elephant", "Integrated NGO Portfolio System (INPPMS)",
            "One system for people who move rhinos and elephants.",
            "Our final-year capstone, built by a team of five for EPI-USE Africa. It plans, funds, staffs and reports conservation projects, and predicts which ones are heading for trouble: 14 subsystems, 136 use cases.",
            ["Angular", "TypeScript", ".NET", "C#", "SQL Server", "Python"],
            [new("Visit the project", "https://www.inppms.me/")]) { Private = ["INF-370-2026/EPI-USE_ERP_API", "INF-370-2026/EPI-USE_ERP_FrontEnd"] },
        new("stage-race", "race", "Vasbyt Stage Race Entry System",
            "Three days through the Karoo, on foot or by bike.",
            "Enter a whole group across six routes and pay once. Everyone fills in their own details and gets a QR pass, which the organisers scan at the start. The shop, donations and programme are part of it.",
            ["Angular", "TypeScript", ".NET", "C#", "PostgreSQL"],
            [new("Visit the site", "https://oraniavasbyt.co.za/")]) { Private = ["stephanbredenhann/vasbyt-projek"] },
        new("holiday-programme", "month", "Holiday Programme Calendar",
            "Everything happening in town this holiday, on one calendar.",
            "Organisers list their own activities, an administrator approves them, and the programme prints as a PDF. It also sells tickets for the Fiets- en Wyntoer.",
            ["Angular", "TypeScript", ".NET", "C#", "PostgreSQL"],
            [new("Open the app", "https://vakansie.orania.co.za/")]) { Private = ["stephanbredenhann/OB-vakansie-program"] },
        new("heli-sim", "radio", "Heli Sim",
            "Crash a helicopter as often as you like.",
            "A simulator for radio-controlled helicopters and FPV racing drones, on Windows and Linux. Fly with the keyboard, or plug in the radio you use at the field.",
            ["C#", "Godot 4", "GLSL", "Blender", "Python"],
            [new("Open the site", "/heli-sim/"), new("Source code", $"{Repo}/heli-sim")]),
        new("wing-profiler", "wing", "Wing Profiler",
            "Design a model wing, then cut it.",
            "Try any of 1,682 airfoils in a wind tunnel, find out how the wing will fly, and get its ribs or foam cores as files for a laser, router or hot wire.",
            ["C#", ".NET", "Avalonia"],
            [new("Open the site", "/wing-profiler/"), new("Source code", $"{Repo}/wing-profiler")]),
        new("fitness-tracker", "weights", "Fitness Tracker",
            "Your weight, food and training on one page.",
            "I built it for myself and some friends. It works out each day's calorie deficit from what you eat and how you train, and runs you through workout plans you can share.",
            ["Angular", "TypeScript", ".NET", "C#", "SQLite"],
            [new("Open the app", "https://fitness.stephanbredenhann.dev/")]) { Private = ["stephanbredenhann/fitness-tracker"] },
        new("flight-tracker", "radar", "ADS‑B Flight Tracker (South Africa)",
            "Every aircraft over South Africa, live on a map.",
            "It uses public ADS-B data. Positions come from the airplanes.live API and photos of each plane from planespotters.net.",
            ["Angular", "TypeScript", "Leaflet"],
            [new("Open the app", "/radar/"), new("Source code", $"{Repo}/Radar---South-Africa-ADS-B-Radar")]),
        new("better-notes", "voice", "Better Notes",
            "Say it out loud. It comes back as notes, todos and groceries.",
            "An AI-first planning app where you bring your own key: the text goes to your own OpenAI-compatible API. Local-first, with no accounts and no backend of its own.",
            ["Expo", "React Native", "TypeScript", "expo-sqlite", "DeepSeek"],
            [new("Download for Android", $"{Repo}/Better-Notes/releases/download/v0.1/Better.Notes.v0.1.apk"), new("Source code", $"{Repo}/Better-Notes")]),
        new("local-kanban", "board", "LocalKanban",
            "A kanban board for Linux that never goes online.",
            "Multiple boards, drag and drop, due dates, coloured labels and live search. No accounts: the data stays in JSON files on your machine.",
            ["C#", ".NET 8", "Avalonia UI", "Linux"],
            [new("Source code", $"{Repo}/local_kanban")]),
    ];

    public static readonly Project[] Tools =
    [
        new("timetable", "week", "TUKS Timetable Builder",
            "A University of Pretoria week without clashes.",
            "Search modules in the official class data, try lecture and tutorial groups against each other, see what clashes, then save the result as a PDF.",
            ["HTML", "CSS", "JavaScript"], [new("Open the app", "/timetable/"), new("Source code", $"{Source}/timetable")]),
        new("background-remover", "cutout", "Background Remover",
            "Cut out a photo without uploading it.",
            "It runs entirely in your browser. The photo never leaves your device.",
            ["HTML", "CSS", "JavaScript"], [new("Open the app", "/bg-remover/"), new("Source code", $"{Source}/bg-remover")]),
        new("qr-maker", "code", "Free QR Code Maker",
            "QR codes for a website, a contact card or plain text.",
            "It runs entirely in your browser, with no account.",
            ["HTML", "CSS", "JavaScript"], [new("Open the app", "/qr-maker/"), new("Source code", $"{Source}/qr-maker")]),
        new("dns-lookup", "signs", "DNS Lookup",
            "Everything a domain will tell you.",
            "Paste any address and get its website, email, nameserver and security records in one go, with every subdomain that ever had a certificate.",
            [".NET", "C#"], [new("Open the app", "/dns/"), new("Source code", $"{Repo}/stephanbredenhann.github.io/blob/main/src/Site.Api/Dns.cs")]),
    ];

    public static readonly Chapter[] Experience =
    [
        new("From Jan 2027", "Junior Software Engineer", "Cirrus Bridge", ["Starting on 1 January 2027, after my internship there."], [new("Cirrus Bridge", "https://cirrusbridge.com/")]),
        new("Aug 2026 to Dec 2026", "Software Engineer Intern", "Cirrus Bridge", ["Started on 17 August 2026, during the last semester of my degree. Cirrus Bridge builds custom web, mobile and AI software in South Africa and the Netherlands."]),
        new("Feb 2025 to Nov 2025", "Information Science Department Tutor", "University of Pretoria",
            ["Tutored first-year students in INL 110 and INL 120, helping with coursework and marking assignments."]),
        new("Mar 2024 to Nov 2026", "Part-Time Bartender", "Buffelsfontein Beesboerdery",
            ["Teamwork, customer service and working efficiently, balanced with full-time study."]),
        new("2020 to now", "Various Hospitality Roles", "Seasonal and Holiday Staff",
            ["Several hospitality jobs over school and university holidays, which taught me to adapt, communicate and stay calm under pressure."]),
    ];

    public static readonly Chapter[] Education =
    [
        new("2027", "BIT Honours", "University of Pretoria", ["Following on from my BIT."]),
        new("2024 to 2026", "BIT (Information Systems)", "University of Pretoria",
            ["First year 76%, second year 71%, third year 77%.", "A degree in IT, with all electives in Information Systems: IT concepts, programming and systems analysis."],
            [new("University of Pretoria", "https://www.up.ac.za/"), new("School of Information Technology", "https://www.up.ac.za/school-of-information-technology"),
                new("Programme Yearbook", "https://www.up.ac.za/yearbooks/2024/EBIT-faculty/UD-programmes/view/12133300")]),
        new("2022", "IEB National Senior Certificate", "Independent Examinations Board (IEB)", ["81% average, with 3 distinctions."]),
    ];

    public static readonly (string Name, string Text)[] Skills =
    [
        ("Languages & Frameworks", "C#, TypeScript, JavaScript, Python, C++, SQL, HTML, CSS, .NET, Angular, Ionic, Node.js, Git, Jupyter Notebooks, NumPy, Matplotlib"),
        ("Interpersonal", "Communication, teamwork, problem solving, adaptability and time management, from group projects, tutoring and customer-facing work"),
        ("Web Development", "Responsive design, accessibility and modern front-end development"),
        ("Software Development", "Object-oriented programming, debugging and software engineering practices"),
        ("Databases", "Relational database management systems and SQL"),
        ("Operating Systems", "At home in Windows and Linux"),
        ("Systems Design & UML", "Design principles and Unified Modeling Language, for design and documentation"),
    ];

    public static readonly Tool[] Apps =
    [
        new("/timetable/", "TUKS Timetable Builder", "EducationalApplication", "TUKS Timetable Builder: find a University of Pretoria timetable without clashes",
            "Search University of Pretoria modules, try lecture and tutorial groups against each other, see every clash, and save your weekly timetable as a PDF. Free, in your browser."),
        new("/radar/", "South Africa Flight Radar", "TravelApplication", "South Africa Flight Radar: live aircraft from ADS-B data",
            "Live map of aircraft over South Africa using public ADS-B data. See callsigns, altitude, speed and photos of the planes flying over you right now."),
        new("/bg-remover/", "Background Remover", "MultimediaApplication", "Background Remover: private, free, runs on your device",
            "Remove the background from a photo without uploading it. The model runs entirely in your browser, so your images never leave your device."),
        new("/qr-maker/", "Free QR Code Maker", "UtilitiesApplication", "Free QR Code Maker: links, contact cards and text",
            "Make a QR code for a website, a contact card or plain text and download it. No account, no expiry, no tracking links. Runs in your browser."),
        new("/dns/", "DNS Lookup", "UtilitiesApplication", "DNS Lookup: every record and subdomain of a domain",
            "Look up A, AAAA, CNAME, MX, NS, TXT, SOA, CAA, HTTPS, DNSSEC, SPF, DKIM, DMARC and SRV records in one go, plus subdomains. Free, no account.", Rendered: true),
        new("/wing-profiler/", "Wing Profiler", "DesignApplication", "Wing Profiler: free airfoil and model aircraft wing design software",
            "Test 1,682 airfoils in a wind tunnel, design a model aircraft wing and export ribs or foam cores as G-code, DXF, PDF or STL. Free, for Windows and Linux.", Rendered: true),
        new("/wing-profiler/first-wing/", "Build your first wing", "DesignApplication", "Build your first model aircraft wing: a step by step guide",
            "Design, cut and glue a 1.2 metre balsa wing for a model trainer. Annotated pictures of every step, a wood list, and all the Wing Profiler shortcuts.", Rendered: true),
        new("/heli-sim/", "Heli Sim", "GameApplication", "Heli Sim: free RC helicopter and FPV drone simulator for Windows and Linux",
            "Learn to fly model helicopters and FPV racing drones on your computer. Six helicopters, two drones, keyboard or EdgeTX radio. Free, for Windows and Linux.", Rendered: true),
        new("/benchmark/", "LLM Games Lab", "EntertainmentApplication", "LLM Games Lab: one prompt, one HTML file, one sitting",
            "Snake, Breakout and an open 3D brief, written by language models from a single prompt and played through by hand.", Hidden: true),
    ];
}
