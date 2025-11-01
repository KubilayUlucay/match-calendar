// Firebase SDKs (Modern v2 Modular Syntax)
const { onSchedule } = require("firebase-functions/v2/scheduler"); 
const { onCall } = require("firebase-functions/v2/https");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore, Timestamp } = require("firebase-admin/firestore");
const { setGlobalOptions } = require("firebase-functions/v2");

// Helper Libraries
const axios = require("axios"); // For making HTTP requests
const cheerio = require("cheerio"); // For parsing HTML (like jQuery)

// Initialize Firebase Admin SDK
initializeApp();
const db = getFirestore();

// Set a global region for all functions
setGlobalOptions({
  region: "europe-west1",
  
  // *** CRITICAL GITHUB PAGES CONFIG ***
  // To allow your GitHub Pages site to call this function,
  // you MUST add your GitHub Pages URL to this list.
  // Example: "https://your-username.github.io"
  // We also allow local files for testing.
  cors: [
    "null", // For 'file://' origins (opening index.html locally)
    // "https://YOUR-USERNAME.github.io" // <-- ADD YOUR LIVE URL HERE
  ]
});


/**
 * Main scheduled function.
 * This runs once per day on a schedule.
 * It scrapes all three sources and saves the results to Firestore.
 */
exports.fetchAndSaveMatches = onSchedule(
  {
    schedule: "every 24 hours synchronized",
    timeZone: "Europe/Istanbul", // Set to your timezone
    timeoutSeconds: 300, // 5 minutes
    memory: "256MiB",
  },
  async (event) => {
    console.log("Running daily match scraper...");

    try {
      // Scrape all sources in parallel
      const [footballMatches, basketballMatches, auroraMatches] = await Promise.all([
        scrapeBesiktasFootball(),
        scrapeBesiktasBasketball(),
        scrapeAuroraCS2(),
      ]);

      // Save to Firestore
      await saveMatchesToFirestore("football", footballMatches);
      await saveMatchesToFirestore("basketball", basketballMatches);
      await saveMatchesToFirestore("aurora", auroraMatches);

      console.log("Successfully scraped and saved all matches.");
    } catch (error) {
      console.error("Error during scheduled scrape:", error);
    }
  }
);

/**
 * An HTTP-callable function so you can manually trigger the scraper
 * from your web app. This is very useful for testing.
 */
exports.runScraperManually = onCall({ timeoutSeconds: 300 }, async (request) => {
  // Note: The 'cors' policy from setGlobalOptions applies to this function.
  console.log("Manually triggering match scraper...");
  try {
    const [footballMatches, basketballMatches, auroraMatches] = await Promise.all([
      scrapeBesiktasFootball(),
      scrapeBesiktasBasketball(),
      scrapeAuroraCS2(),
    ]);

    await saveMatchesToFirestore("football", footballMatches);
    await saveMatchesToFirestore("basketball", basketballMatches);
    await saveMatchesToFirestore("aurora", auroraMatches);

    const successMsg = `Successfully scraped ${footballMatches.length} football, ${basketballMatches.length} basketball, and ${auroraMatches.length} Aurora matches.`;
    console.log(successMsg);
    return { success: true, message: successMsg };
  } catch (error) {
    console.error("Error during manual scrape:", error);
    return { success: false, message: error.message };
  }
});


// --- SCRAPER FUNCTIONS ---

/**
 * Scrapes Beşiktaş football matches from mackolik.com.
 * *** NEW (Nov 1, 2025) to use mackolik.com as source ***
 */
async function scrapeBesiktasFootball() {
  const url = "https://www.mackolik.com/takim/beşiktaş/maçlar/2ez9cvam9lp9jyhng3eh3znb4";
  console.log("Scraping Beşiktaş Football from:", url);

  try {
    // mackolik.com requires a realistic User-Agent header
    const { data } = await axios.get(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36",
        "Accept-Language": "tr-TR,tr;q=0.9,en-US;q=0.8,en;q=0.7",
      },
    });
    
    const $ = cheerio.load(data);
    const matches = [];
    let currentLeague = "Unknown League"; // This will hold the league name from the header row

    // Find the main table body
    const tableBody = $("table.p0c-team-matches__wrapper tbody");
    if (tableBody.length === 0) {
      console.log("BJK Football Scraper: Could not find table body '.p0c-team-matches__wrapper tbody'.");
      return [];
    }

    // Iterate over all rows in the table body
    tableBody.find("tr.p0c-team-matches__row").each((i, el) => {
      const $row = $(el);

      // Check if this is a league header row
      const leagueCell = $row.find(".p0c-team-matches__cell--league a.p0c-team-matches__league-link");
      if (leagueCell.length > 0) {
        currentLeague = leagueCell.text().trim();
        console.log(`BJK Football Scraper: Found new league section: ${currentLeague}`);
        return; // This is a header row, so we skip to the next row
      }

      // Check if this is an UPCOMING match row
      // Upcoming matches have a link with class 'p0c-team-matches__button--start-time'
      const matchButton = $row.find("a.p0c-team-matches__button--start-time");
      if (matchButton.length > 0) {
        
        // This is an upcoming match, extract its data
        const homeTeam = $row.find(".p0c-team-matches__team--home .p0c-team-matches__team-full-name").text().trim();
        const awayTeam = $row.find(".p0c-team-matches__team--away .p0c-team-matches__team-full-name").text().trim();
        
        // Get the timestamp from the date span
        const dateSpan = $row.find(".p0c-team-matches__match-date").first();
        const dateTimestamp = dateSpan.attr("data-utc"); // e.g., "1762709400000"

        // Log what we found for debugging
        console.log(`BJK Football Match Found: ${homeTeam} vs ${awayTeam}, League: ${currentLeague}, Timestamp: ${dateTimestamp}`);

        if (dateTimestamp) {
          const eventDate = new Date(parseInt(dateTimestamp, 10));
          
          const matchData = {
            title: `${homeTeam} vs ${awayTeam} (${currentLeague})`,
            eventDate: Timestamp.fromDate(eventDate),
            location: homeTeam.includes("Beşiktaş") ? "Home" : "Away", // Simpler location
            details: `Beşiktaş Football Match (${currentLeague})`,
          };
          matches.push(matchData);
          console.log("...Added to list.");
        } else {
          console.log("...Skipped (No valid timestamp).");
        }
      }
    });

    console.log(`Found ${matches.length} upcoming Beşiktaş Football matches.`);
    return matches;
  } catch (error) {
    console.error("Error scraping Beşiktaş Football:", error.message);
     if (error.response) {
        // Log status code and part of the response if the request failed
        console.error("Scraper Error Status:", error.response.status);
        console.error("Scraper Error Data:", String(error.response.data).substring(0, 200) + "...");
    }
    return []; // Return empty array on error
  }
}

/**
 * Scrapes Beşiktaş basketball matches from mackolik.com.
 * *** UPDATED (Nov 1, 2025) to use mackolik.com as new source ***
 */
async function scrapeBesiktasBasketball() {
  const url = "https://www.mackolik.com/basketbol/takim/beşiktaş-gain/maçlar/8z1xon628i3z0fzga522navq";
  console.log("Scraping Beşiktaş Basketball from:", url);

  try {
    // mackolik.com requires a realistic User-Agent header
    const { data } = await axios.get(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36",
        "Accept-Language": "tr-TR,tr;q=0.9,en-US;q=0.8,en;q=0.7",
      },
    });
    
    const $ = cheerio.load(data);
    const matches = [];
    let currentLeague = "Unknown League"; // This will hold the league name from the header row

    // Find the main table body
    const tableBody = $("table.p0c-team-matches__wrapper tbody");
    if (tableBody.length === 0) {
      console.log("BJK Scraper: Could not find table body '.p0c-team-matches__wrapper tbody'.");
      return [];
    }

    // Iterate over all rows in the table body
    tableBody.find("tr.p0c-team-matches__row").each((i, el) => {
      const $row = $(el);

      // Check if this is a league header row
      const leagueCell = $row.find(".p0c-team-matches__cell--league a.p0c-team-matches__league-link");
      if (leagueCell.length > 0) {
        currentLeague = leagueCell.text().trim();
        console.log(`BJK Scraper: Found new league section: ${currentLeague}`);
        return; // This is a header row, so we skip to the next row
      }

      // Check if this is an UPCOMING match row
      // Upcoming matches have a link with class 'p0c-team-matches__button--start-time'
      const matchButton = $row.find("a.p0c-team-matches__button--start-time");
      if (matchButton.length > 0) {
        
        // This is an upcoming match, extract its data
        const homeTeam = $row.find(".p0c-team-matches__team--home .p0c-team-matches__team-full-name").text().trim();
        const awayTeam = $row.find(".p0c-team-matches__team--away .p0c-team-matches__team-full-name").text().trim();
        
        // Get the timestamp from the date span
        const dateSpan = $row.find(".p0c-team-matches__match-date").first();
        const dateTimestamp = dateSpan.attr("data-utc"); // e.g., "1762709400000"

        // Log what we found for debugging
        console.log(`BJK Match Found: ${homeTeam} vs ${awayTeam}, League: ${currentLeague}, Timestamp: ${dateTimestamp}`);

        if (dateTimestamp) {
          const eventDate = new Date(parseInt(dateTimestamp, 10));
          
          const matchData = {
            title: `${homeTeam} vs ${awayTeam} (${currentLeague})`,
            eventDate: Timestamp.fromDate(eventDate),
            location: homeTeam.includes("Beşiktaş") ? "Home" : "Away", // Simpler location
            details: `Beşiktaş Basketball Match (${currentLeague})`,
          };
          matches.push(matchData);
          console.log("...Added to list.");
        } else {
          console.log("...Skipped (No valid timestamp).");
        }
      }
    });

    console.log(`Found ${matches.length} upcoming Beşiktaş Basketball matches.`);
    return matches;
  } catch (error) {
    console.error("Error scraping Beşiktaş Basketball:", error.message);
     if (error.response) {
        // Log status code and part of the response if the request failed
        console.error("Scraper Error Status:", error.response.status);
        console.error("Scraper Error Data:", String(error.response.data).substring(0, 200) + "...");
    }
    return []; // Return empty array on error
  }
}

/**
 * Scrapes Aurora CS2 matches from HLTV.org.
 */
async function scrapeAuroraCS2() {
  const url = "https://www.hltv.org/team/11861/aurora#tab-matchesBox";
  console.log("Scraping Aurora CS2 from:", url);

  try {
    // HLTV.org often requires a realistic User-Agent header
    const { data } = await axios.get(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36",
        "Accept-Language": "en-US,en;q=0.9",
      },
    });

    const $ = cheerio.load(data);
    const matches = [];
    
    // Find the correct container for matches
    const matchesBox = $("#matchesBox");
    if(matchesBox.length === 0) {
        console.log("Could not find Aurora matches container '#matchesBox'.");
        return [];
    }

    // HLTV lists upcoming matches in elements with class 'upcomingMatch'
    matchesBox.find(".upcomingMatch").each((i, el) => {
      // The time is in a unix timestamp on a div
      const timeDiv = $(el).find(".matchTime.upcoming.ready");
      const unixTimestamp = timeDiv.attr("data-unix");
      
      // Get the opponent's name
      const opponentName = $(el).find(".matchTeamName").text().trim() || "TBD";
      
      // Get the event name
      const eventName = $(el).find(".matchEventName").text().trim() || "TBD";

      console.log(`Aurora Match Found: vs ${opponentName} (${eventName}), Timestamp: ${unixTimestamp}`);

      if (unixTimestamp) {
        // Convert Unix timestamp (milliseconds) to JavaScript Date
        const eventDate = new Date(parseInt(unixTimestamp, 10));

        matches.push({
          title: `Aurora vs ${opponentName} (${eventName})`,
          eventDate: Timestamp.fromDate(eventDate),
          location: "Online",
          details: `Aurora CS2 Match (${eventName})`,
        });
        console.log("...Added to list.");
      } else {
        console.log("...Skipped (No valid timestamp).");
      }
    });
    
    console.log(`Found ${matches.length} upcoming Aurora CS2 matches.`);
    return matches.slice(0, 15); // Return only the next 15 matches max
  } catch (error) {
    console.error("Error scraping Aurora CS2:", error.message);
    return []; // Return empty array on error
  }
}

// --- DATABASE HELPER ---

/**
 * Deletes all old matches and saves new ones for a specific team.
 * This prevents duplicate entries.
 * @param {string} collectionName - 'football', 'basketball' or 'aurora'
 *@param {Array} matches - The array of match objects to save.
 */
async function saveMatchesToFirestore(collectionName, matches) {
  if (!matches) {
    console.log(`Match list for ${collectionName} is undefined. Skipping save.`);
    return;
  }

  const collectionRef = db.collection(collectionName);

  console.log(`Deleting old matches for ${collectionName}...`);
  const deleteSnapshot = await collectionRef.get();
  const deleteBatch = db.batch();
  deleteSnapshot.forEach((doc) => {
    deleteBatch.delete(doc.ref);
  });
  await deleteBatch.commit();
  console.log(`Deleted ${deleteSnapshot.size} old matches for ${collectionName}.`);
  
  // Only save if there are new matches to add
  if (matches.length === 0) {
    console.log(`No new matches to save for ${collectionName}.`);
    return;
  }

  console.log(`Saving ${matches.length} new matches for ${collectionName}...`);
  const addBatch = db.batch();
  matches.forEach((match) => {
    const newDocRef = collectionRef.doc(); // Create a new doc with a random ID
    addBatch.set(newDocRef, match);
  });
  await addBatch.commit();
  
  console.log(`Successfully saved ${matches.length} new matches for ${collectionName}.`);
}

