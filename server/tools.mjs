// The small apps served next to the site. Their own files stay untouched (radar is build output from another repo);
// everything search engines and share previews need is added to the <head> on the way out.
export const TOOLS = [
    {
        path: '/timetable/', name: 'TUKS Timetable Builder', category: 'EducationalApplication',
        title: 'TUKS Timetable Builder: find a University of Pretoria timetable without clashes',
        description: 'Search University of Pretoria modules, try lecture and tutorial groups against each other, see every clash, and save your weekly timetable as a PDF. Free, in your browser.',
    },
    {
        path: '/radar/', name: 'South Africa Flight Radar', category: 'TravelApplication',
        title: 'South Africa Flight Radar: live aircraft from ADS-B data',
        description: 'Live map of aircraft over South Africa using public ADS-B data. See callsigns, altitude, speed and photos of the planes flying over you right now.',
    },
    {
        path: '/bg-remover/', name: 'Background Remover', category: 'MultimediaApplication',
        title: 'Background Remover: private, free, runs on your device',
        description: 'Remove the background from a photo without uploading it. The model runs entirely in your browser, so your images never leave your device.',
    },
    {
        path: '/qr-maker/', name: 'Free QR Code Maker', category: 'UtilitiesApplication',
        title: 'Free QR Code Maker: links, contact cards and text',
        description: 'Make a QR code for a website, a contact card or plain text and download it. No account, no expiry, no tracking links. Runs in your browser.',
    },
    { path: '/benchmark/', name: 'LLM Games Lab', category: 'EntertainmentApplication', title: 'LLM Games Lab: one prompt, one HTML file, one sitting', description: 'Snake, Breakout and an open 3D brief, written by language models from a single prompt and played through by hand.', hidden: true },
];
export const toolSlug = (tool) => tool.path.replaceAll('/', '');
