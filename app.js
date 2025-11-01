// STEP 1: Firebase Configuration
//
// PASTE YOUR CONFIG OBJECT HERE
//
const firebaseConfig = {
  apiKey: "AIzaSyDb63nUoSQCcSgkX9M0Uv_Bfi0Ws258-Wk",
  authDomain: "match-calendar-1.firebaseapp.com",
  projectId: "match-calendar-1",
  storageBucket: "match-calendar-1.firebasestorage.app",
  messagingSenderId: "885389103275",
  appId: "1:885389103275:web:6bd90b53e0d67ff3a527ee",
  measurementId: "G-3ZHWHVJF3B"
};

// Initialize Firebase
firebase.initializeApp(firebaseConfig);
const db = firebase.firestore();

// Get a reference to the Cloud Functions
// We get the default app instance first, then specify the region.
const functions = firebase.app().functions("europe-west1");

// Wait for the DOM to be fully loaded before running app logic
document.addEventListener("DOMContentLoaded", () => {
    // Check if Firebase config is still the placeholder
    if (firebaseConfig.apiKey === "YOUR_API_KEY") {
        const errorMsg = '<p style="color: red; font-weight: bold;">Firebase is not configured. Please paste your `firebaseConfig` object into `app.js`.</p>';
        document.getElementById("football-matches").innerHTML = errorMsg;
        document.getElementById("basketball-matches").innerHTML = errorMsg;
        document.getElementById("aurora-matches").innerHTML = errorMsg;
        return;
    }
    
    // Load matches from Firestore
    loadMatches('football', 'football-matches');
    loadMatches('basketball', 'basketball-matches');
    loadMatches('aurora', 'aurora-matches');

    // Set up the manual scraper button
    const scraperButton = document.getElementById("run-scraper-button");
    const scraperStatus = document.getElementById("scraper-status");
    
    scraperButton.addEventListener("click", async () => {
        scraperButton.disabled = true;
        scraperStatus.textContent = "Running scraper... (This may take 30-60 seconds)";
        scraperStatus.style.color = "#0056b3";

        try {
            // Get the callable function
            const runScraper = functions.httpsCallable('runScraperManually');
            // Call the function
            const result = await runScraper();
            
            if (result.data.success) {
                scraperStatus.textContent = `Success! ${result.data.message}. Reloading matches...`;
                scraperStatus.style.color = "green";
                // Reload the matches on the page
                loadMatches('football', 'football-matches');
                loadMatches('basketball', 'basketball-matches');
                loadMatches('aurora', 'aurora-matches');
            } else {
                throw new Error(result.data.message);
            }

        } catch (error) {
            console.error("Error running scraper:", error);
            scraperStatus.textContent = `Error: ${error.message}`;
            scraperStatus.style.color = "red";
        } finally {
            scraperButton.disabled = false;
        }
    });
});

/**
 * Fetches matches from a specific Firestore collection and renders them.
 * @param {string} collectionName - The name of the Firestore collection ('football', 'basketball', or 'aurora').
 *Id - The ID of the HTML element to populate.
 */
async function loadMatches(collectionName, elementId) {
    const matchListElement = document.getElementById(elementId);
    matchListElement.innerHTML = `<p>Connecting to database for ${collectionName}...</p>`; // Clear old content

    try {
        const snapshot = await db.collection(collectionName)
            .orderBy("eventDate", "asc")
            .get();

        if (snapshot.empty) {
            matchListElement.innerHTML = `<p>No upcoming ${collectionName} matches found in database.</p>`;
            return;
        }

        // Clear loading message
        matchListElement.innerHTML = "";

        snapshot.forEach(doc => {
            const match = doc.data();
            // Basic validation
            if (match.eventDate && match.title) {
                const matchElement = createMatchElement(match);
                matchListElement.appendChild(matchElement);
            } else {
                console.warn("Skipping invalid match object:", doc.id, match);
            }
        });

    } catch (error)
    {
        console.error(`Error loading ${collectionName} matches:`, error);
        matchListElement.innerHTML = `<p style="color: red;">Error loading matches. Check console for details. (Are your Firestore rules set to 'test mode'?)</p>`;
    }
}

/**
 * Creates an HTML element for a single match.
 * @param {object} match - The match data object from Firestore.
 * @returns {HTMLElement} A div element representing the match.
 */
function createMatchElement(match) {
    const item = document.createElement('div');
    item.className = 'match-item';

    // Format the date for display
    // The 'eventDate' field from Firestore must be a Timestamp object
    const eventDate = match.eventDate.toDate();
    const displayTime = eventDate.toLocaleString('tr-TR', {
        dateStyle: 'medium',
        timeStyle: 'short'
    });

    const details = document.createElement('div');
    details.className = 'match-details';
    details.textContent = match.title;
    item.appendChild(details);

    const time = document.createElement('div');
    time.className = 'match-time';
    time.textContent = displayTime;
    item.appendChild(time);

    // Create Google Calendar button
    const calendarButton = document.createElement('button');
    calendarButton.className = 'calendar-button google';
    calendarButton.textContent = 'Add to Google Calendar';
    calendarButton.onclick = () => {
        const googleLink = generateGoogleCalendarLink(match);
        window.open(googleLink, '_blank');
    };
    item.appendChild(calendarButton);

    return item;
}

/**
 * Generates a Google Calendar link for a specific match.
 * @param {object} match - The match data object.
 * @returns {string} A URL to create a Google Calendar event.
 */
function generateGoogleCalendarLink(match) {
    const title = encodeURIComponent(match.title);
    const location = encodeURIComponent(match.location || 'Online / TBD');
    const details = encodeURIComponent(match.details || `Match: ${match.title}`);

    // Format dates to Google's required ISO format (YYYYMMDDTHHMMSSZ)
    // We assume a 2-hour duration for the event.
    const startTime = match.eventDate.toDate();
    const endTime = new Date(startTime.getTime() + 2 * 60 * 60 * 1000); // Add 2 hours

    const formatDate = (date) => {
        // .toISOString() -> 2025-11-01T17:32:00.000Z
        // We need -> 20251101T173200Z
        return date.toISOString().replace(/-|:|\.\d+/g, '');
    };

    const dates = `${formatDate(startTime)}/${formatDate(endTime)}`;

    return `https://www.google.com/calendar/render?action=TEMPLATE&text=${title}&dates=${dates}&details=${details}&location=${location}`;
}

