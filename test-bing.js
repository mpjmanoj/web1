const https = require('https');
const cheerio = require('cheerio');

const query = 'schools in bangalore';
const url = `https://www.bing.com/search?q=${encodeURIComponent(query)}`;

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

        // Bing Selectors
        $('li.b_algo').each((i, el) => {
            const titleEl = $(el).find('h2 a').first();
            const snippetEl = $(el).find('.b_caption p').first();

            const title = titleEl.text().trim();
            const url = titleEl.attr('href');
            const snippet = snippetEl.text().trim();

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
