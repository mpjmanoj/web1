const https = require('https');
const cheerio = require('cheerio');

const query = 'schools in bangalore';
const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;

const options = {
    headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.5',
    }
};

console.log(`Fetching ${url}...`);

https.get(url, options, (res) => {
    let data = '';
    res.on('data', chunk => data += chunk);
    res.on('end', () => {
        console.log(`Fetched ${data.length} bytes.`);

        const $ = cheerio.load(data);
        const results = [];

        // DDG Selectors
        $('.result').each((i, el) => {
            const titleEl = $(el).find('.result__title a').first();
            const snippetEl = $(el).find('.result__snippet').first();

            const title = titleEl.text().trim();
            let url = titleEl.attr('href');
            const snippet = snippetEl.text().trim();

            if (url && url.includes('uddg=')) {
                try {
                    url = decodeURIComponent(url.split('uddg=')[1].split('&')[0]);
                } catch (e) { }
            }

            if (title && url) {
                results.push({ title, url, snippet });
            }
        });

        console.log(`Found ${results.length} results.`);
        results.forEach((r, i) => {
            console.log(`${i + 1}. ${r.title}\n   ${r.url}`);
        });

        if (results.length === 0) {
            console.log('--- DEBUG HTML START ---');
            console.log(data.substring(0, 500));
            console.log('--- DEBUG HTML END ---');
        }
    });
}).on('error', err => {
    console.error('Error:', err.message);
});
