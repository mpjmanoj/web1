document.addEventListener('DOMContentLoaded', () => {
    // Elements
    const searchQuery = document.getElementById('searchQuery');
    const crawlBtn = document.getElementById('crawlBtn');
    const btnText = crawlBtn.querySelector('.btn-text');
    const spinner = crawlBtn.querySelector('.spinner');

    const statusSection = document.getElementById('statusSection');
    const statusBadge = document.getElementById('statusBadge');
    const progressBarFill = document.getElementById('progressBarFill');
    const progressText = document.getElementById('progressText');
    const statusMessage = document.getElementById('statusMessage');
    const totalLinksEl = document.getElementById('totalLinks');
    const processedLinksEl = document.getElementById('processedLinks');
    const resultsCountEl = document.getElementById('resultsCount');

    const resultsSection = document.getElementById('resultsSection');
    const resultsTable = document.getElementById('resultsTable');
    const resultsBody = document.getElementById('resultsBody');
    const exportBtn = document.getElementById('exportBtn');
    const viewResultsBtn = document.getElementById('viewResultsBtn');
    const stopBtn = document.getElementById('stopBtn');

    let currentSessionId = null;
    let eventSource = null;
    let crawledData = [];

    // Stop Crawl Button
    stopBtn.addEventListener('click', async () => {
        if (!currentSessionId) return;

        try {
            const response = await fetch(`/api/stop/${currentSessionId}`, { method: 'POST' });
            if (response.ok) {
                console.log('Stop signal sent');
                stopBtn.disabled = true;
                stopBtn.textContent = 'Stopping...';
            }
        } catch (error) {
            console.error('Error stopping crawl:', error);
        }
    });

    // View Results Button
    viewResultsBtn.addEventListener('click', async () => {
        if (!currentSessionId) {
            alert('No crawl session found. Please start a new crawl.');
            return;
        }

        try {
            const response = await fetch(`/api/status/${currentSessionId}`);
            if (!response.ok) throw new Error('Failed to fetch results');

            const data = await response.json();
            console.log('Fetched status data:', data);

            if (data.results && data.results.length > 0) {
                crawledData = data.results;
                renderResults(data.results);
                resultsSection.classList.remove('hidden');
                exportBtn.disabled = false;
                alert(`Loaded ${data.results.length} results!`);
            } else {
                alert('No results available yet. Wait for crawl to complete.');
            }
        } catch (error) {
            console.error('Error fetching results:', error);
            alert('Failed to load results: ' + error.message);
        }
    });

    // Start Crawl
    crawlBtn.addEventListener('click', async () => {
        const query = searchQuery.value.trim();
        if (!query) {
            alert('Please enter a search query');
            return;
        }

        resetUI();
        setLoading(true);

        try {
            const response = await fetch('/api/crawl', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ query })
            });

            if (!response.ok) throw new Error('Failed to start crawl');

            const data = await response.json();
            currentSessionId = data.sessionId;

            // Start listening for updates
            startEventStream(currentSessionId);
            statusSection.classList.remove('hidden');
            stopBtn.style.display = 'block';
            stopBtn.disabled = false;
            stopBtn.innerHTML = '<ion-icon name="stop-circle-outline"></ion-icon> Stop Crawl';

        } catch (error) {
            console.error(error);
            alert('Error starting crawl: ' + error.message);
            setLoading(false);
        }
    });

    // Export to Excel
    exportBtn.addEventListener('click', async () => {
        if (!crawledData.length) return;

        try {
            const response = await fetch('/api/export', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    query: searchQuery.value,
                    data: crawledData
                })
            });

            if (!response.ok) throw new Error('Export failed');

            const blob = await response.blob();
            const url = window.URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `crawl_results_export.xlsx`;
            document.body.appendChild(a);
            a.click();
            window.URL.revokeObjectURL(url);
            document.body.removeChild(a);

        } catch (error) {
            console.error('Export error:', error);
            alert('Failed to export data');
        }
    });

    function startEventStream(sessionId) {
        if (eventSource) eventSource.close();

        eventSource = new EventSource(`/api/stream/${sessionId}`);

        eventSource.onmessage = (event) => {
            const data = JSON.parse(event.data);
            console.log('Received SSE data:', data);

            // Update Status
            updateStatus(data);

            if (data.status === 'completed' || data.status === 'error' || data.status === 'stopped') {
                console.log('Crawl finished with status:', data.status);
                console.log('Results received:', data.results);
                eventSource.close();
                setLoading(false);
                viewResultsBtn.disabled = false; // Enable manual view button
                stopBtn.style.display = 'none'; // Hide stop button

                if (data.results && data.results.length > 0) {
                    console.log('Rendering', data.results.length, 'results');
                    crawledData = data.results;
                    renderResults(data.results);
                    resultsSection.classList.remove('hidden');
                    exportBtn.disabled = false;
                } else {
                    console.warn('No results in data or empty results array');
                    alert('Crawl completed but no results found. Click "View Results" to try loading them manually.');
                }
            }
        };

        eventSource.onerror = (error) => {
            console.error('SSE Error:', error);
            eventSource.close();
            setLoading(false);
            alert('Connection error. Please try again.');
        };
    }

    function updateStatus(data) {
        statusBadge.textContent = data.status;
        statusBadge.className = `badge ${data.status === 'error' ? 'bg-red-100 text-red-800' : 'bg-blue-100 text-blue-800'}`;

        statusMessage.textContent = data.statusMessage || 'Processing...';

        const progress = data.progress || 0;
        progressBarFill.style.width = `${progress}%`;
        progressText.textContent = `${progress}%`;

        totalLinksEl.textContent = data.totalLinks || 0;
        processedLinksEl.textContent = data.processedLinks || 0;
        resultsCountEl.textContent = data.resultsCount || 0;
    }

    function renderResults(results) {
        resultsBody.innerHTML = '';

        results.forEach((item, index) => {
            const row = document.createElement('tr');
            row.innerHTML = `
                <td>${index + 1}</td>
                <td><div style="font-weight: 500;">${escapeHtml(item.title)}</div></td>
                <td><a href="${item.url}" target="_blank" class="text-blue-600 hover:underline" style="display: block; max-width: 250px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${item.url}</a></td>
                <td><div style="font-size: 0.875rem; color: #4B5563; max-width: 300px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;">${escapeHtml(item.snippet)}</div></td>
                <td>
                    <a href="${item.url}" target="_blank" title="Visit Link">
                        <button class="btn-icon"><ion-icon name="open-outline"></ion-icon></button>
                    </a>
                </td>
            `;
            resultsBody.appendChild(row);
        });
    }

    function setLoading(isLoading) {
        if (isLoading) {
            crawlBtn.disabled = true;
            btnText.textContent = 'Crawling...';
            spinner.classList.remove('hidden');
            searchQuery.disabled = true;
        } else {
            crawlBtn.disabled = false;
            btnText.textContent = 'Start Crawl';
            spinner.classList.add('hidden');
            searchQuery.disabled = false;
        }
    }

    function resetUI() {
        statusSection.classList.add('hidden');
        resultsSection.classList.add('hidden');
        resultsBody.innerHTML = '';
        exportBtn.disabled = true;
        viewResultsBtn.disabled = true;
        stopBtn.style.display = 'none';
        crawledData = [];
        updateStatus({
            status: 'Initializing',
            progress: 0,
            totalLinks: 0,
            processedLinks: 0,
            resultsCount: 0
        });
    }

    function escapeHtml(text) {
        if (!text) return '';
        return text
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#039;");
    }
});
