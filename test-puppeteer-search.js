const puppeteer = require('puppeteer');

(async () => {
    console.log('Launching browser...');
    const browser = await puppeteer.launch({
        headless: "new",
        args: ['--no-sandbox', '--disable-setuid-sandbox']
    });

    try {
        const page = await browser.newPage();
        await page.setViewport({ width: 1366, height: 768 });
        await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36');

        console.log('Navigating to DuckDuckGo...');
        await page.goto('https://duckduckgo.com/?q=schools+in+bangalore&ia=web', { waitUntil: 'networkidle2' });

        // Take a screenshot to see what's happening
        const screenshotPath = 'C:\\Users\\admin\\.gemini\\antigravity\\brain\\2d24499d-0915-48dc-aac5-1d2a9c37aea7\\ddg_debug.png';
        await page.screenshot({ path: screenshotPath });
        console.log(`Screenshot saved to ${screenshotPath}`);

        console.log('Extracting results...');
        const data = await page.evaluate(() => {
            const items = [];
            // DuckDuckGo selectors (updated for current DOM)
            // They often use article tags or div.nrn-react-div
            const containers = document.querySelectorAll('article, div.nrn-react-div, .result');
            containers.forEach(el => {
                const titleEl = el.querySelector('h2 a') || el.querySelector('a.result__a');
                const link = titleEl?.href;
                const title = titleEl?.innerText;

                if (title && link) items.push({ title, link });
            });
            return {
                count: items.length,
                results: items,
                bodySnippet: document.body.innerText.substring(0, 500)
            };
        });

        console.log(`Found ${data.count} results.`);
        console.log(`Body text snippet: ${data.bodySnippet}`);
        data.results.slice(0, 3).forEach(r => console.log(`- ${r.title} (${r.link})`));

    } catch (error) {
        console.error('Error:', error);
    } finally {
        await browser.close();
    }
})();
