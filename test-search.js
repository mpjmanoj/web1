const cheerio = require('cheerio');
const https = require('https');

// Quick test
async function testSearch() {
    const query = "test search";
    const searchUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;

    https.get(searchUrl, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' } }, (res) => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => {
            const $ = cheerio.load(data);
            console.log('Total .result elements:', $('.result').length);
            console.log('Total .result__a elements:', $('.result__a').length);
            console.log('Total .result__title elements:', $('.result__title').length);

            $('.result').each((i, el) => {
                const titleEl = $(el).find('.result__title a, .result__a').first();
                const url = titleEl.attr('href');
                const title = titleEl.text().trim();
                console.log(`Result ${i + 1}: ${title} - ${url}`);
            });
        });
    });
}

testSearch();
