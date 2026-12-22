namespace Site;

public sealed record Link(string Text, string Url);
public sealed record Shot(string Src, int Width, int Height, string Alt);
public sealed record Project(string Name, string Text, string[] Made, Link[] Links, Shot? Shot = null);
public sealed record Chapter(string When, string What, string Where, string[] Text, Link[]? Links = null);

/// <summary>The small apps served next to the site. Their own files stay untouched; Head.Inject adds what search engines need.</summary>
public sealed record Tool(string Path, string Name, string Category, string Title, string Description, bool Hidden = false)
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
        new("Community Road Paving Crowdfunding Platform",
            "Residents fund road paving together by buying 1 m² sections on an interactive map. It tracks construction progress in real time, with role-based access for buyers and administrators. The project currently serves as a proof of concept for a real-world application.",
            ["Angular", "TypeScript", ".NET Core", "C#", "Azure"],
            [new("Open the app", "https://bou.orania.co.za/"), new("Source code", $"{Repo}/Diamant-Laan-Projek")],
            new("/work/stadsboufonds.webp", 1600, 1000, "The Stadsboufonds homepage: a dirt road, and a counter showing how many square metres are paid for")),
        new("ADS-B Flight Tracker, South Africa",
            "Live aircraft on a map, from public ADS-B data. Positions come from the airplanes.live API and photos of each plane from planespotters.net.",
            ["Angular", "TypeScript", "Leaflet"],
            [new("Open the app", "/radar/"), new("Source code", $"{Repo}/Radar---South-Africa-ADS-B-Radar")],
            new("/work/radar.webp", 1280, 800, "A map of South Africa with 27 aircraft on it and a list of callsigns")),
        new("Better Notes",
            "An AI-first notes and planning app where you bring your own key. Type or speak freely; the text goes to your own OpenAI-compatible API and comes back as notes, todos and groceries. Local-first, with no accounts and no backend of its own.",
            ["Expo", "React Native", "TypeScript", "expo-sqlite", "DeepSeek"],
            [new("Download for Android", $"{Repo}/Better-Notes/releases/download/v0.1/Better.Notes.v0.1.apk"), new("Source code", $"{Repo}/Better-Notes")]),
        new("LocalKanban",
            "A minimal, fully local kanban board for Linux. Multiple boards, drag and drop, due dates, coloured labels and live search. No network and no accounts: the data stays in JSON files on your machine.",
            ["C#", ".NET 8", "Avalonia UI", "Linux"],
            [new("Source code", $"{Repo}/local_kanban")]),
    ];

    public static readonly Project[] Tools =
    [
        new("TUKS Timetable Builder",
            "Work out a University of Pretoria weekly timetable from the official class data. Search modules, try lecture and tutorial groups against each other, see what clashes, then save the result as a PDF.",
            ["HTML", "CSS", "JavaScript"], [new("Open the app", "/timetable/"), new("Source code", $"{Source}/timetable")],
            new("/work/timetable.webp", 1280, 800, "A week of lectures and tutorials in the timetable builder")),
        new("Background Remover", "Remove image backgrounds entirely in your browser. The photo never leaves your device.",
            ["HTML", "CSS", "JavaScript"], [new("Open the app", "/bg-remover/"), new("Source code", $"{Source}/bg-remover")]),
        new("Free QR Code Maker", "Make QR codes for a website, a contact card or plain text. Runs entirely in your browser.",
            ["HTML", "CSS", "JavaScript"], [new("Open the app", "/qr-maker/"), new("Source code", $"{Source}/qr-maker")]),
    ];

    public static readonly Chapter[] Experience =
    [
        new("Feb 2025 to Nov 2025", "Information Science Department Tutor", "University of Pretoria",
            ["Tutored first-year students in INL 110 and INL 120, helping with coursework and marking assignments."]),
        new("Mar 2024 to now", "Part-time bartender", "Buffelsfontein Beesboerdery",
            ["Teamwork, customer service and working efficiently, balanced with full-time study."]),
        new("2020 to now", "Various hospitality roles", "Seasonal and holiday staff",
            ["Several hospitality jobs over school and university holidays, which taught me to adapt, communicate and stay calm under pressure."]),
    ];

    public static readonly Chapter[] Education =
    [
        new("2024 to 2026", "BIT (Information Science)", "University of Pretoria",
            ["First year 76%, second year 71%, third year 76% (first semester).", "A degree in IT with a focus on Information Science: IT concepts, programming and systems analysis."],
            [new("University of Pretoria", "https://www.up.ac.za/"), new("School of Information Technology", "https://www.up.ac.za/school-of-information-technology"),
                new("Programme yearbook", "https://www.up.ac.za/yearbooks/2024/EBIT-faculty/UD-programmes/view/12133300")]),
        new("2022", "National Senior Certificate", "Independent Examinations Board (IEB)", ["81% average, with 3 distinctions."]),
    ];

    public static readonly (string Name, string Text)[] Skills =
    [
        ("Languages", "C#, TypeScript, JavaScript, Python, C++, SQL, HTML, CSS"),
        ("Frameworks and tools", ".NET, Angular, Ionic, Node.js, Git, Jupyter Notebooks, NumPy, Matplotlib"),
        ("Web development", "Responsive design, accessibility and modern front-end development"),
        ("Software development", "Object-oriented programming, debugging and software engineering practices"),
        ("Databases", "Relational database management systems and SQL"),
        ("Systems design", "Design principles and UML, for design and documentation"),
        ("Operating systems", "At home in Windows and Linux"),
        ("With people", "Communication, teamwork, problem solving, adaptability and time management, from group projects, tutoring and customer-facing work"),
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
        new("/benchmark/", "LLM Games Lab", "EntertainmentApplication", "LLM Games Lab: one prompt, one HTML file, one sitting",
            "Snake, Breakout and an open 3D brief, written by language models from a single prompt and played through by hand.", Hidden: true),
    ];
}
