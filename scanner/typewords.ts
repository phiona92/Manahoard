/**
 * What cards say in their type line, by today's English type and by language. Wording that changed over the years is
 * listed as well; a star means that more words follow. Order: en, de, fr, it, es, pt.
 */
export const TYPE_LANGS = ['en', 'de', 'fr', 'it', 'es', 'pt'];
export const TYPE_WORDS: Record<string, string[]> = {
  "Legendary Creature": ["Legendary Creature|Summon*|Creature", "Legendäre Kreatur|Kreatur|Beschwörung*", "Créature légendaire|Créature|Invoquer*", "Creatura Leggendaria|Evoca*|Creatura", "Criatura legendaria|Criatura", "Criatura Lendária|Criatura"],
  "Artifact": ["Artifact", "Artefakt", "Artefact", "Artefatto", "Artefacto", "Artefato"],
  "Enchantment": ["Enchantment|Enchant Creature|Enchant Land|Enchant Artifact|Enchant Permanent", "Verzauberung|Kreaturenverzauberung|Verzaubere Kreatur|Landverzauberung|Artefaktverzauberung", "Enchantement|Enchanter|Enchanter*|Enchanter : créature", "Incantesimo|Incanta Creatura", "Encantamiento|Encantar criatura", "Encantamento|Encantar Criatura"],
  "Sorcery": ["Sorcery", "Hexerei", "Rituel", "Stregoneria", "Conjuro", "Feitiço"],
  "Creature": ["Creature|Summon*", "Kreatur|Beschwörung*", "Créature|Invoquer*", "Creatura|Evoca*", "Criatura", "Criatura"],
  "Instant": ["Instant", "Spontanzauber|Unterbrechungszauber", "Éphémère", "Istantaneo", "Instantáneo", "Mágica Instantânea"],
  "Land": ["Land", "Land", "Terrain", "Terra", "Tierra", "Terreno"],
  "Legendary Enchantment": ["Legendary Enchantment", "Legendäre Verzauberung", "Enchantement légendaire", "Incantesimo Leggendario", "Encantamiento legendario", "Encantamento Lendário"],
  "Artifact Creature": ["Artifact Creature", "Artefaktkreatur", "Créature-artefact", "Creatura Artefatto", "Criatura artefacto", "Criatura Artefato"],
  "Legendary Land": ["Legendary Land", "Legendäres Land", "Terrain légendaire", "Terra Leggendaria", "Tierra legendaria", "Terreno Lendário"],
  "Kindred Sorcery": ["Kindred Sorcery|Tribal Sorcery", "Stammes-Hexerei|Stammeshexerei", "Rituel tribal|Rituel de clan", "Stregoneria Tribale", "Conjuro tribal", "Feitiço Tribal"],
  "Enchantment Creature": ["Enchantment Creature", "Verzauberungskreatur", "Créature-enchantement", "Creatura Incantesimo", "Criatura encantamiento", "Criatura Encantamento"],
  "Legendary Artifact Creature": ["Legendary Artifact Creature", "Legendäre Artefaktkreatur|Artefaktkreatur", "Créature-artefact légendaire|Créature-artefact", "Creatura Artefatto Leggendaria|Creatura Artefatto", "Criatura artefacto legendaria|Criatura artefacto", "Criatura Artefato Lendária|Criatura Artefato"],
  "Snow Creature": ["Snow Creature", "Verschneite Kreatur", "Créature neigeuse", "Creatura Neve", "Criatura nevada", "Criatura da Neve"],
  "Legendary Artifact": ["Legendary Artifact", "Legendäres Artefakt", "Artefact légendaire", "Artefatto Leggendario", "Artefacto legendario", "Artefato Lendário"],
  "Legendary Planeswalker": ["Legendary Planeswalker|Planeswalker", "Legendärer Planeswalker|Planeswalker", "Planeswalker légendaire|Planeswalker", "Planeswalker Leggendario|Planeswalker", "Planeswalker legendario|Planeswalker", "Planeswalker Lendário|Planeswalker|Planinauta"],
  "Artifact Land": ["Artifact Land", "Artefakt, Land|Artefaktland", "Terrain-artefact", "Terra Artefatto", "Tierra artefacto", "Terreno Artefato"],
  "Legendary Enchantment Creature": ["Legendary Enchantment Creature", "Legendäre Verzauberungskreatur", "Créature-enchantement légendaire", "Creatura Incantesimo Leggendaria", "Criatura encantamiento legendaria", "Criatura Encantamento Lendária"],
  "Basic Land": ["Basic Land|Land", "Standardland|Land", "Terrain de base|Terrain", "Terra Base|Terra", "Tierra básica|Tierra", "Terreno Básico|Terreno"],
  "Kindred Instant": ["Kindred Instant|Tribal Instant", "Stammes-Spontanzauber", "Éphémère tribal|Éphémère de clan", "Istantaneo Tribale", "Instantáneo tribal", "Mágica Instantânea Tribal"],
  "Kindred Enchantment": ["Kindred Enchantment|Tribal Enchantment", "Stammes-Verzauberung", "Enchantement tribal|Enchantement de clan", "Incantesimo Tribale|Incantesimo Affine", "Encantamiento tribal|Encantamiento estirpe", "Encantamento Tribal|Encantamento de Estirpe"],
  "Snow Land": ["Snow Land", "Verschneites Land", "Terrain neigeux", "Terra Neve", "Tierra nevada", "Terreno da Neve"],
  "Kindred Artifact": ["Kindred Artifact|Tribal Artifact", "Stammes-Artefakt", "Artefact de clan|Artefact tribal", "Artefatto Affine|Artefatto Tribale", "Artefacto tribal", "Artefato Tribal"],
  "Snow Artifact": ["Snow Artifact", "Verschneites Artefakt", "Artefact neigeux", "Artefatto Neve", "Artefacto nevado", "Artefato da Neve"],
  "Legendary Snow Creature": ["Legendary Snow Creature", "Legendäre verschneite Kreatur", "Créature neigeuse légendaire", "Creatura Neve Leggendaria", "Criatura nevada legendaria", "Criatura da Neve Lendária"],
  "Legendary Enchantment Artifact": ["Legendary Enchantment Artifact", "Legendäres Verzauberungsartefakt", "Artefact-enchantement légendaire", "Artefatto Incantesimo Leggendario", "Artefacto encantamiento legendario", "Artefato Encantamento Lendário"],
  "Snow Sorcery": ["Snow Sorcery", "Verschneite Hexerei", "Rituel neigeux", "Stregoneria Neve", "Conjuro nevado", "Feitiço da Neve"],
  "Basic Snow Land": ["Basic Snow Land", "Verschneites Standardland", "Terrain neigeux de base", "Terra Neve Base", "Tierra básica nevada", "Terreno da Neve Básico|Terreno Básico da Neve"],
  "Legendary Sorcery": ["Legendary Sorcery", "Legendäre Hexerei", "Rituel légendaire", "Stregoneria Leggendaria", "Conjuro legendario", "Feitiço Lendário"],
};
