// Activity listings written by hand the way suppliers describe them, each with what a person would say is included.
// They are NOT produced by Lumina's data generator. Many say what is NOT included, which is where a keyword
// search goes wrong ("Lunch not included" contains the word lunch).
//
//   DEV      the parser was tuned until it got these right.
//   HOLDOUT  never looked at while tuning; its score is the honest estimate on text not seen before.
//
// Columns: title, description, transfer, meal, ticket, live guide, hours, cancellation.
export const DEV = [
  ['Dubai City Tour', 'Half-day tour. Lunch not included. Hotel pickup is not available.', 'none', 'none', 'standard', false, 4, 'unknown'],
  ['Desert Safari with BBQ Dinner and Hotel Pickup', 'Free cancellation up to 24 hours before the start.', 'shared', 'bbq', 'standard', false, null, 'free'],
  ['Burj Khalifa At The Top: Level 124 & 125 Ticket', 'Skip-the-line entry. Non-refundable.', 'none', 'none', 'skip', false, null, 'nonref'],
  ['Louvre Museum Guided Tour with Skip-the-Line Access', '2-hour guided tour with an expert guide.', 'none', 'none', 'skip', true, 2, 'unknown'],
  ['Eiffel Tower Summit Access', 'Audio guide available at extra cost. Duration: 90 minutes.', 'none', 'none', 'standard', false, 1.5, 'unknown'],
  ['Private Abu Dhabi Day Trip from Dubai', 'Full-day private tour with private car and driver. Lunch included. Free cancellation.', 'private', 'lunch', 'standard', false, 8, 'free'],
  ['Seine River Dinner Cruise', '2.5 hours. Excludes: hotel transfers, drinks.', 'none', 'dinner', 'standard', false, 2.5, 'unknown'],
  ['Bangkok Floating Market Tour', 'Includes hotel pickup and drop-off, English-speaking guide and lunch.', 'shared', 'lunch', 'standard', true, null, 'unknown'],
  ['VIP Desert Safari', 'Private 4x4 transfer, BBQ dinner, VIP seating.', 'private', 'bbq', 'vip', false, null, 'unknown'],
  ['Tower of London Entry Ticket', 'Self-guided visit. No refunds.', 'none', 'none', 'standard', false, null, 'nonref'],
  ['Singapore Night Safari with Transfers', 'Shared coach transfer from selected hotels. Dinner is optional and can be added.', 'shared', 'none', 'standard', false, null, 'unknown'],
  ['Gardens by the Bay Admission', 'Without guide. Meals not included.', 'none', 'none', 'standard', false, null, 'unknown'],
  ['Mount Fuji Full-Day Trip with Lunch', 'Guided coach tour (10 hours).', 'none', 'lunch', 'standard', true, 10, 'unknown'],
  ['Dhow Cruise Marina', 'Dinner buffet on board. Pick-up not included.', 'none', 'dinner', 'standard', false, null, 'unknown'],
  ['Universal Studios Singapore Express Pass', 'Priority access to rides.', 'none', 'none', 'skip', false, null, 'unknown'],
  ['Bosphorus Sunset Cruise', 'Does not include hotel transfer. Snacks included.', 'none', 'none', 'standard', false, null, 'unknown'],
  ['Grand Palace & Wat Pho Half-Day Tour', 'Hotel pickup. Live guide. Entrance fees not included.', 'shared', 'none', 'standard', true, 4, 'unknown'],
  ['Stonehenge and Bath Day Trip', 'Free cancellation up to 24 hours in advance. Duration 11 hours. Lunch at own expense.', 'none', 'none', 'standard', false, 11, 'free'],
  ['Topkapi Palace Fast Track Ticket with Audio Guide', '', 'none', 'none', 'skip', false, null, 'unknown'],
  ['Ubud Monkey Forest Private Tour', 'Private driver and vehicle, guide, lunch.', 'private', 'lunch', 'standard', true, null, 'unknown'],
  ['Statue of Liberty & Ellis Island', 'Ferry ticket. Not refundable.', 'none', 'none', 'standard', false, null, 'nonref'],
  ['Tokyo Skytree Admission', 'Up to 2 hours. Free cancellation', 'none', 'none', 'standard', false, 2, 'free'],
  ['Empire State Building VIP Access', 'Premium ticket with priority entrance.', 'none', 'none', 'vip', false, null, 'unknown'],
  ['Chao Phraya Dinner Cruise with Hotel Transfer', 'Round-trip shared transfer. 2 hrs.', 'shared', 'dinner', 'standard', false, 2, 'unknown'],
];

export const HOLDOUT = [
  ['Dubai Frame Ticket', 'Entry ticket only. Transfers are not included.', 'none', 'none', 'standard', false, null, 'unknown'],
  ['Sunrise Mount Batur Trek with Breakfast', 'Private hotel pickup, local guide, breakfast at the summit. 6 hours.', 'private', 'breakfast', 'standard', true, 6, 'unknown'],
  ['Versailles Palace Skip-the-Line Guided Tour', 'No hotel pickup. Meet your guide at the entrance.', 'none', 'none', 'skip', true, null, 'unknown'],
  ['London Eye Fast-Track Ticket', 'Non refundable.', 'none', 'none', 'skip', false, null, 'nonref'],
  ['Old Goa Churches Half Day Tour', 'Includes: private car, guide. Excludes: lunch, entry fees.', 'private', 'none', 'standard', true, 4, 'unknown'],
  ['Sentosa Cable Car Sky Pass', 'Round trip. Free cancellation up to 48 hours before.', 'none', 'none', 'standard', false, null, 'free'],
  ['Hagia Sophia Guided Tour', 'Small group. 1.5 hours. Lunch is not provided.', 'none', 'none', 'standard', true, 1.5, 'unknown'],
  ['Spice Plantation Tour with Lunch', 'Hotel transfers available at an additional charge.', 'none', 'lunch', 'standard', false, null, 'unknown'],
  ['Evening Desert Safari', 'BBQ dinner, shared 4x4 pickup, live shows. Full refund if cancelled 24 hours in advance.', 'shared', 'bbq', 'standard', false, null, 'free'],
  ['Thames River Cruise', 'Hop-on hop-off. No guide. No meals.', 'none', 'none', 'standard', false, null, 'unknown'],
  ['Ayutthaya Temples Full Day Private Tour', 'Private air-conditioned vehicle with driver, English speaking guide, lunch.', 'private', 'lunch', 'standard', true, 8, 'unknown'],
  ['Top of the Rock Observation Deck', 'Standard admission. Express pass can be purchased on site.', 'none', 'none', 'standard', false, null, 'unknown'],
  ['Mandovi River Sunset Cruise with Dinner', 'Pickup not available.', 'none', 'dinner', 'standard', false, null, 'unknown'],
  ['teamLab Planets Tokyo Ticket', 'Not included: transportation, food and drinks.', 'none', 'none', 'standard', false, null, 'unknown'],
  ['Central Park Bike Ride', '2 hours bike rental. Guide optional.', 'none', 'none', 'standard', false, 2, 'unknown'],
  ['Nusa Penida Island Day Tour', 'Fast boat transfers, hotel pickup, lunch and guide included. 10 hrs.', 'shared', 'lunch', 'standard', true, 10, 'unknown'],
];

// FRESH: written and labelled on 2026-11-18 after DEV and HOLDOUT had both been looked at. Scored once, the parser was
// NOT changed afterwards; its score is the clean estimate.
export const FRESH = [
  ['Dubai Marina Yacht Cruise', '2-hour shared cruise. Soft drinks included. Hotel transfers not included. Free cancellation up to 24 hours in advance.', 'none', 'none', 'standard', false, 2, 'free'],
  ['Louvre Museum Timed-Entry Ticket', 'Reserved entry time. Non-refundable. No guide.', 'none', 'none', 'standard', false, null, 'nonref'],
  ['Abu Dhabi Grand Mosque and Louvre Day Trip from Dubai', 'Full-day tour with hotel pickup, lunch at a local restaurant and a professional guide.', 'shared', 'lunch', 'standard', true, 8, 'unknown'],
  ['Bangkok Night Food Tour by Tuk-Tuk', 'Includes dinner tastings at 8 stops and a local guide. 4 hours. Hotel pickup is not included.', 'none', 'dinner', 'standard', true, 4, 'unknown'],
  ['Seine River Cruise', 'One-hour sightseeing cruise. Free cancellation.', 'none', 'none', 'standard', false, 1, 'free'],
  ['Private Half-Day Singapore City Tour', 'Private vehicle with driver-guide. Entrance fees included.', 'private', 'none', 'standard', true, 4, 'unknown'],
  ['Warner Bros. Studio Tour London with Transport', 'Round-trip coach transfer from central London. Self-guided. Non-refundable.', 'shared', 'none', 'standard', false, null, 'nonref'],
  ['Desert Safari with Camel Ride and Breakfast', 'Morning safari, 4x4 pickup from your hotel, breakfast in the desert camp. Duration: 4 hours.', 'shared', 'breakfast', 'standard', false, 4, 'unknown'],
  ['Gardens by the Bay: Cloud Forest and Flower Dome', 'Skip the ticket queue. Admission only - transfers and guide are not included.', 'none', 'none', 'skip', false, null, 'unknown'],
  ['Eiffel Tower Guided Climb by Stairs', '1.5-hour tour with a live guide. Summit access is not included. Cancel up to 24 hours before for a full refund.', 'none', 'none', 'standard', true, 1.5, 'free'],
  ['Ayutthaya Day Trip by Boat with Lunch', 'Shared hotel pickup. English-speaking guide. Buffet lunch on the river cruise. 10 hours.', 'shared', 'lunch', 'standard', true, 10, 'unknown'],
  ['Tower of London Early Access Tour', 'VIP early entry before opening with a Beefeater guide.', 'none', 'none', 'vip', true, null, 'unknown'],
  ['Dubai Creek Dinner Dhow Cruise', 'International buffet dinner, live entertainment. Pick-up and drop-off from Dubai hotels.', 'shared', 'dinner', 'standard', false, null, 'unknown'],
  ['Montmartre Walking Tour', '2 hours. Small group with a local guide. No meals included.', 'none', 'none', 'standard', true, 2, 'unknown'],
  ['Sentosa Island Private Transfer and Universal Studios Ticket', 'One-way private transfer. Standard admission.', 'private', 'none', 'standard', false, null, 'unknown'],
  ['Chao Phraya Sunset Cruise', 'Drinks and snacks on board. Not refundable.', 'none', 'none', 'standard', false, null, 'nonref'],
];
