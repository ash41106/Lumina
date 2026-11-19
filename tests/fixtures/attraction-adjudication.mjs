// Hand check of every attraction pair Lumina merged although Wikidata IDs say they differ, on the live catalogue
// (snapshot server/data/lumina.db, 2026-11-19). As with hotels, Wikidata often has two items for one site: the
// institution and its building, the monument and its complex, or a duplicate item.
//
//   same       one site a visitor would book or visit (one ticket, one door)
//   different  two places
//   unsure     could not tell. Scored as if Wikidata were right (counts against us).
//
// tools/eval.mjs reports the raw Wikidata score AND the score with these verdicts applied, side by side.
// Pairs not listed here (for example after a new fetch) are scored by Wikidata alone.
export const ATTRACTION_ADJUDICATED = [
  ['osm:1:node/2246355036', 'wikidata:1:Q4059427', 'same', 'Dubai Aquarium & Underwater Zoo | Dubai Aquarium and Underwater Zoo (47 m) - Wikidata has two items for one attraction'],
  ['osm:2:way/201611261', 'wikidata:2:Q63762324', 'different', "Cathedral of Notre Dame | Cathédrale primitive Notre-Dame de Paris (18 m) - the second is the early cathedral that stood there, long demolished"],
  ['wikivoyage:2:Paris/4th arrondissement#5', 'wikidata:2:Q63762324', 'different', 'Notre-Dame de Paris | Cathédrale primitive Notre-Dame de Paris (9 m) - the early cathedral, long demolished'],
  ['osm:2:way/21999403', 'wikidata:2:Q16638401', 'same', "Galerie de Botanique | Galerie de Botanique (13 m) - OSM tags the building with the museum's item"],
  ['osm:2:node/326372977', 'wikidata:2:Q3280855', 'different', 'Robinier du square René Viviani | Square René-Viviani (16 m) - a famous tree inside the square, listed on its own'],
  ['wikivoyage:2:Paris/12th arrondissement#9', 'wikidata:2:Q2859191', 'same', 'Palais de la Porte Dorée | Aquarium du palais de la Porte Dorée (4 m) - the aquarium is in the palace and one admission covers both'],
  ['wikidata:2:Q1709616', 'wikivoyage:2:Paris/4th arrondissement#4', 'different', "Saint-Louis en l'Île | Île Saint-Louis (97 m) - a church and the island it stands on"],
  ['wikidata:2:Q3390656', 'wikidata:2:Q936633', 'different', 'place du Palais-Bourbon | Palais Bourbon (166 m) - the square and the palace on it'],
  ['wikivoyage:3:London/Richmond-Kew#19', 'wikidata:3:Q18748726', 'same', 'Royal Botanic Gardens | Royal Botanic Gardens, Kew (204 m) - the institution and its listed grounds'],
  ['osm:3:way/25911545', 'wikivoyage:3:London/West#22', 'same', 'Gunnersbury Park Museum | Gunnersbury Park Museum (422 m) - same museum; the guide links the park item'],
  ['osm:3:way/369161987', 'wikidata:3:Q2576524', 'different', "St Paul's Cathedral | Old St Paul's Cathedral (22 m) - the medieval cathedral, destroyed in 1666"],
  ['wikivoyage:3:London/City of London#7', 'wikidata:3:Q2576524', 'different', "St Paul's Cathedral | Old St Paul's Cathedral (14 m) - the medieval cathedral, destroyed in 1666"],
  ['osm:3:way/31510288', 'osm:3:way/96237005', 'same', 'Royal Academy of Arts | Royal Academy (61 m) - the academy and its building, Burlington House'],
  ['wikidata:3:Q270920', 'osm:3:way/96237005', 'same', 'Royal Academy of Arts | Royal Academy (80 m) - the academy and its building, Burlington House'],
  ['wikivoyage:3:London/Mayfair-Marylebone#15', 'osm:3:way/96237005', 'same', 'The Royal Academy of Arts | Royal Academy (65 m) - the academy and its building, Burlington House'],
  ['osm:3:way/1217996820', 'wikivoyage:3:London/Greenwich#7', 'same', 'Old Royal Naval College | The Royal Naval College (211 m) - the site and the former college'],
  ['osm:3:way/35535194', 'wikivoyage:3:London/Greenwich#7', 'same', 'Old Royal Naval College | The Royal Naval College (87 m) - the site and the former college'],
  ['wikidata:3:Q1753590', 'wikivoyage:3:London/Greenwich#7', 'same', 'Old Royal Naval College | The Royal Naval College (171 m) - the site and the former college'],
  ['osm:3:way/129870347', 'wikivoyage:3:London/West#24', 'same', 'The Musical Museum | The Musical Museum (8 m) - Wikidata has two items for one museum'],
  ['wikidata:3:Q3868648', 'wikivoyage:3:London/West#24', 'same', 'Musical Museum | The Musical Museum (11 m) - Wikidata has two items for one museum'],
  ['osm:3:node/12565855519', 'wikivoyage:3:London/South Kensington-Chelsea#51', 'unsure', 'Royal College of Music Museum | Royal College of Music (21 m) - the museum is inside the college; the guide entry may mean either'],
  ['osm:3:relation/2354019', 'wikivoyage:3:London/Holborn-Clerkenwell#2', 'same', "Lincoln's Inn | The Honourable Society of Lincoln's Inn (117 m) - the inn and the society that runs it"],
  ['osm:3:way/123557148', 'wikivoyage:3:London/Westminster#7', 'same', 'Elizabeth Tower | Elizabeth Tower (5 m) - the tower and the bell (Big Ben) items'],
  ['wikidata:3:Q2122620', 'wikivoyage:3:London/Soho#11', 'same', 'Sondheim Theatre | Sondheim Theatre (2 m) - Wikidata has two items for one theatre'],
  ['wikidata:3:Q7588299', 'wikidata:3:Q7593309', 'unsure', "St. Helen's | St Helen's Bishopsgate (35 m) - probably the same church, could not confirm"],
  ['osm:4:way/171984328', 'wikidata:4:Q55756195', 'same', 'Singapore Oceanarium | Singapore Oceanarium (207 m) - Wikidata has two items for one attraction'],
  ['wikidata:4:Q24036204', 'wikidata:4:Q85790128', 'same', 'Oasia Hotel Downtown | Oasia Hotel Downtown (259 m) - Wikidata has two items for one building'],
  ['wikidata:4:Q3236019', 'wikidata:4:Q4201688', 'different', 'National Stadium | National Stadium (41 m) - the old stadium (demolished 2010) and the new one on its site'],
  ['wikivoyage:4:Singapore/Riverside#10', 'wikivoyage:4:Singapore/Riverside#14', 'same', 'National Art Gallery | Old Supreme Court Building (128 m) - the gallery occupies the old Supreme Court; one entrance'],
  ['osm:8:relation/3926057', 'wikidata:8:Q7495962', 'different', 'Jama Masjid | Shia Jama Masjid, Delhi (43 m) - two mosques'],
  ['wikidata:8:Q233678', 'wikidata:8:Q7495962', 'different', 'Jama Masjid, Delhi | Shia Jama Masjid, Delhi (0 m) - two mosques; Wikidata gives them one point'],
  ['wikivoyage:8:Delhi/Old Delhi#20', 'wikidata:8:Q7495962', 'different', 'Jama Masjid | Shia Jama Masjid, Delhi (0 m) - two mosques'],
  ['wikivoyage:8:Delhi/South#1', 'osm:8:way/818709474', 'same', 'Qutb Minar | Qutub Minar Complex (78 m) - the minaret and its complex; one ticket'],
  ['osm:8:way/220385654', 'wikivoyage:8:Delhi/South East#10', 'same', "Humayun's Tomb | Humayun's Tomb (179 m) - the tomb and the World Heritage complex; one ticket"],
  ['osm:8:way/220385654', 'osm:8:relation/2914318', 'same', "Humayun's Tomb | Humayun's Tomb Complex (198 m) - the tomb and its complex; one ticket"],
  ['wikidata:8:Q10648170', 'wikivoyage:8:Delhi/South#5', 'same', 'Quwwatul-Islam Mosque | Quwwat ul-Islam Mosque (0 m) - Wikidata has two items for one mosque'],
];
