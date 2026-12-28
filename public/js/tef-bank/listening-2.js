// An original practice test in the format of the TEF Canada listening test.
// How a test is written: see README, "Adding a TEF test".
const STANCE = ['Tout à fait pour', 'Pour, mais à certaines conditions', 'Tout à fait contre', 'Sans opinion'];
const stance = (who, a, why) => ({ q: `Que pense ${who} ?`, o: STANCE, fixed: true, a, skill: 'inference', why });

export default {
  id: 'listening-2',
  kind: 'listening',
  title: 'Listening 2',
  docs: [
    // ---------- A: conversations and pictures ----------
    { part: 'A', half: 1, lines: [
      ['M1', 'Bonjour madame, qu’est-ce que je vous sers ?'],
      ['F1', 'Je vais prendre un thé, s’il vous plaît. Non, attendez, il fait trop chaud. Plutôt un jus d’orange.'],
      ['M1', 'Avec des glaçons ?'],
      ['F1', 'Oui, merci. Et rien à manger pour l’instant.'],
    ], questions: [{ q: 'Que commande la cliente ?', pictures: true, o: ['🍊🧃', '🍵', '☕🥐', '🍊🍰'], alt: ['orange juice', 'tea', 'coffee and a croissant', 'an orange and a cake'], skill: 'detail', why: 'She changes her mind: “Plutôt un jus d’orange”, and “rien à manger”.' }] },
    { part: 'A', half: 2, lines: [
      ['F2', 'Tu as vu le temps qu’ils annoncent pour samedi ?'],
      ['M2', 'De la pluie le matin, non ?'],
      ['F2', 'Ils ont changé d’avis. Du soleil toute la journée, mais un vent très fort sur la côte.'],
      ['M2', 'Alors on oublie le bateau. On fera le tour du lac à pied.'],
    ], questions: [{ q: 'Que vont-ils faire samedi ?', pictures: true, o: ['🚶🌳', '⛵', '☔🏠', '🏊'], alt: ['go for a walk', 'go sailing', 'stay at home in the rain', 'go swimming'], skill: 'detail', why: 'The wind is too strong for the boat: “On fera le tour du lac à pied.”' }] },
    { part: 'A', half: 1, lines: [
      ['M2', 'Allô, madame Petit ? Je suis en bas de chez vous pour la machine à laver.'],
      ['F1', 'La machine ? Mais elle marche très bien ! C’est pour le four que j’ai appelé. Il ne chauffe plus.'],
      ['M2', 'Ah, pardon, on m’a mal renseigné. J’ai mes outils, je monte quand même.'],
      ['F1', 'Troisième étage. L’ascenseur est en panne, désolée !'],
    ], questions: [{ q: 'Que vient réparer l’homme ?', pictures: true, o: ['🍗♨️', '👕🫧', '🛗', '📺'], alt: ['the oven', 'the washing machine', 'the lift', 'the television'], skill: 'detail', why: '“C’est pour le four que j’ai appelé. Il ne chauffe plus.” The washing machine works; the lift is broken too, but that is not his job.' }] },
    { part: 'A', half: 2, lines: [
      ['F1', 'Je ne le reconnais pas, sur cette photo. C’est lequel, ton frère ?'],
      ['M1', 'Pas le barbu, ça, c’est mon cousin. Mon frère est à côté.'],
      ['F1', 'Celui avec les lunettes ?'],
      ['M1', 'Non, de l’autre côté. Avec le chapeau. Il ne le quitte jamais, même à table !'],
    ], questions: [{ q: 'Qui est le frère de l’homme ?', pictures: true, o: ['🤠', '🧔', '🤓', '👨‍🍳'], alt: ['a man with a hat', 'a man with a beard', 'a man with glasses', 'a cook'], skill: 'detail', why: 'The man with the beard is the cousin, and it is not the one with glasses: “Avec le chapeau.”' }] },

    // ---------- B: announcements ----------
    { part: 'B', half: 1, title: 'Annonce', lines: [
      ['M2', 'Votre attention, s’il vous plaît. Un sac à dos noir a été trouvé dans la salle d’attente. Son propriétaire est prié de se présenter à l’accueil avec une pièce d’identité. Sans nouvelles de sa part dans dix minutes, nous ferons appel au service de sécurité.'],
    ], questions: [{ q: 'À qui s’adresse cette annonce ?', o: ['À une personne qui a oublié un sac', 'À une personne qui a trouvé un sac', 'Aux agents de sécurité', 'À une personne qui a perdu ses papiers'], skill: 'idea', why: '“Son propriétaire est prié de se présenter à l’accueil”: the message is for the owner of the bag that was found.' }] },
    { part: 'B', half: 2, title: 'Annonce', lines: [
      ['F1', 'En raison d’un match au stade, la station Victoire sera fermée ce soir à partir de dix-huit heures. Les rames ne s’y arrêteront pas. Pour rejoindre le stade, descendez à la station Hôtel de Ville, puis suivez les panneaux. Il faut compter dix minutes de marche.'],
    ], questions: [{ q: 'Comment aller au stade ce soir ?', o: ['En marchant depuis la station Hôtel de Ville', 'En descendant à la station Victoire', 'En prenant un bus spécial', 'En partant avant dix-huit heures seulement'], skill: 'detail', why: 'Get off at “Hôtel de Ville”, then “dix minutes de marche”. Trains do not stop at Victoire.' }] },
    { part: 'B', half: 1, title: 'Annonce', lines: [
      ['F2', 'Chers spectateurs, le spectacle va commencer. Nous vous remercions d’éteindre vos téléphones. Pour des raisons de santé, le rôle principal sera tenu ce soir par Louis Garnier, à la place d’Antoine Mercier. Nous vous souhaitons une excellente soirée.'],
    ], questions: [{ q: 'Quel changement annonce-t-on ?', o: ['Un acteur en remplace un autre', 'Le spectacle commence plus tard', 'La pièce a été remplacée', 'Le spectacle est plus court'], skill: 'detail', why: 'The main part “sera tenu par Louis Garnier, à la place d’Antoine Mercier”.' }] },
    { part: 'B', half: 2, title: 'Annonce', lines: [
      ['M1', 'Avis aux parents. Demain, une partie du personnel de la cantine sera en grève. L’école accueillera les élèves normalement, mais aucun repas chaud ne sera servi. Merci de prévoir un pique-nique. La garderie du soir, elle, est maintenue.'],
    ], questions: [{ q: 'Que doivent faire les parents ?', o: ['Préparer un repas froid', 'Garder leurs enfants à la maison', 'Venir chercher les enfants plus tôt', 'Prévenir l’école d’une absence'], skill: 'detail', why: '“Merci de prévoir un pique-nique.” School and evening care are open as usual.' }] },
    { part: 'B', half: 1, title: 'Annonce', lines: [
      ['F1', 'Vous avez envie de changer d’air sans vider votre compte ? Jusqu’au trente juin, Loisirs Express vous propose ses week-ends à moitié prix pour tout départ en semaine. Attention, l’offre n’est valable qu’en agence, pas sur notre site. Alors, à bientôt chez nous !'],
    ], questions: [{ q: 'Comment profiter de cette offre ?', o: ['En se rendant dans une agence', 'En réservant sur le site', 'En partant le samedi', 'En partant après le mois de juin'], skill: 'detail', why: '“L’offre n’est valable qu’en agence, pas sur notre site.” “Ne … que” means only.' }] },

    // ---------- B: voicemails ----------
    { part: 'B', half: 2, title: 'Message sur répondeur', lines: [
      ['M1', 'Bonjour madame, garage Fontaine. Votre voiture est prête, vous pouvez passer jusqu’à dix-neuf heures. Nous avons changé les freins, comme prévu. Par contre, vos pneus avant sont usés. Ce n’est pas urgent, mais il faudra y penser avant l’hiver.'],
    ], questions: [{ q: 'Pourquoi le garage appelle-t-il ?', o: ['Pour dire que la voiture est réparée', 'Pour demander l’accord de la cliente', 'Pour annoncer un retard', 'Pour vendre des pneus d’hiver'], skill: 'idea', why: '“Votre voiture est prête.” The tyres are only advice for later: “ce n’est pas urgent”.' }] },
    { part: 'B', half: 1, title: 'Message sur répondeur', lines: [
      ['F2', 'Salut Nadia, c’est Julie. Merci encore pour hier soir, c’était super ! Dis, je crois que j’ai laissé mon écharpe chez toi, la rouge. Pas la peine de me l’apporter, je repasse dans ton quartier jeudi. Laisse-la juste chez la gardienne. Bisous !'],
    ], questions: [{ q: 'Que doit faire Nadia ?', o: ['Donner l’écharpe à la gardienne', 'Apporter l’écharpe à Julie', 'Attendre Julie chez elle jeudi', 'Chercher l’écharpe dans la rue'], skill: 'detail', why: '“Laisse-la juste chez la gardienne.” Julie says there is no need to bring it (“pas la peine de me l’apporter”).' }] },
    { part: 'B', half: 2, title: 'Message sur répondeur', lines: [
      ['M2', 'Bonjour, Étienne Rousseau, de la société Lumex. Nous avons bien étudié votre candidature. Votre profil ne correspond pas tout à fait au poste que nous proposions. En revanche, un autre service recrute, et j’ai pensé à vous immédiatement. Seriez-vous libre pour en parler cette semaine ?'],
    ], questions: [{ q: 'Que veut dire cet homme ?', o: ['Il souhaite proposer un autre poste', 'Il refuse définitivement la candidature', 'Il confirme une embauche', 'Il demande des documents'], skill: 'idea', why: 'Not the job she applied for, but “un autre service recrute, et j’ai pensé à vous”.' }] },
    { part: 'B', half: 1, title: 'Message sur répondeur', lines: [
      ['F1', 'Bonjour, c’est Claire, votre voisine du dessous. Je suis désolée de vous déranger au travail, mais il y a de l’eau qui coule de mon plafond, dans la salle de bains. Cela vient sûrement de chez vous. Je n’ai pas réussi à joindre le propriétaire. Pouvez-vous rentrer rapidement, ou me dire qui a vos clés ?'],
    ], questions: [{ q: 'Que veut la voisine ?', o: ['Que quelqu’un ouvre l’appartement du dessus', 'Qu’on lui prête une salle de bains', 'Qu’on lui donne le numéro du propriétaire', 'Que son voisin fasse moins de bruit'], skill: 'inference', why: 'Water drips from above. She asks the neighbour to come home or say “qui a vos clés”, so that someone can get in.' }] },
    { part: 'B', half: 2, title: 'Message sur répondeur', lines: [
      ['M1', 'Oui, Sandrine, c’est Michel. J’ai lu ton rapport dans le train. Bon. Il y a de bonnes choses, je ne dis pas le contraire. Mais je me demande si le client va comprendre où tu veux en venir. On devrait peut-être le reprendre ensemble avant vendredi, tu ne crois pas ? Appelle-moi.'],
    ], questions: [{ q: 'Que pense Michel du rapport ?', o: ['Il manque de clarté', 'Il est excellent', 'Il arrive trop tard', 'Il est trop court'], skill: 'inference', why: 'Polite criticism: he wonders if the client will see “où tu veux en venir” (what you are getting at), and wants to rework it.' }] },

    // ---------- B: street interviews ----------
    { part: 'B', half: 1, title: 'Micro-trottoir : interdire le téléphone au lycée ?', lines: [
      ['F1', 'Interdire le téléphone au lycée ? Mon fils a seize ans, il en a besoin pour ses horaires de bus, et moi pour savoir où il est. C’est à nous, les parents, d’éduquer nos enfants, pas à un règlement. Non, vraiment, c’est une très mauvaise idée.'],
    ], questions: [stance('la première personne', 2, '“C’est une très mauvaise idée”: she needs to reach her son and sees no case for a rule.')] },
    { part: 'B', half: 1, title: 'Micro-trottoir : interdire le téléphone au lycée ?', lines: [
      ['M1', 'J’enseigne depuis vingt ans. L’année où mon établissement l’a supprimé, j’ai vu les élèves se remettre à discuter dans la cour. Alors oui, partout, tout le temps, et sans exception !'],
    ], questions: [stance('la deuxième personne', 0, '“Partout, tout le temps, et sans exception”: a teacher who has seen it work.')] },
    { part: 'B', half: 1, title: 'Micro-trottoir : interdire le téléphone au lycée ?', lines: [
      ['F2', 'En classe, d’accord, ça me paraît normal. Mais pendant la pause, il faut nous laisser respirer. Si on fait la différence entre les deux, moi, ça me va.'],
    ], questions: [stance('la troisième personne', 1, 'Yes in class, no during breaks: “si on fait la différence entre les deux, moi, ça me va”.')] },
    { part: 'B', half: 2, title: 'Micro-trottoir : rendre les transports gratuits ?', lines: [
      ['M2', 'Gratuits, gratuits… Rien n’est gratuit ! Quelqu’un paiera, et ce sera nous, avec nos impôts. Et le jour où il faudra réparer les bus, il n’y aura plus un sou. Très peu pour moi.'],
    ], questions: [stance('la première personne', 2, '“Rien n’est gratuit !” and “très peu pour moi” (not for me): he is against it.')] },
    { part: 'B', half: 2, title: 'Micro-trottoir : rendre les transports gratuits ?', lines: [
      ['F2', 'Pour les étudiants et les gens qui gagnent peu, évidemment qu’il faut le faire. Mais moi, avec mon salaire, je peux payer mon ticket. Donc la gratuité, oui, à condition de la réserver à ceux qui en ont besoin.'],
    ], questions: [stance('la deuxième personne', 1, '“Oui, à condition de la réserver à ceux qui en ont besoin.”')] },
    { part: 'B', half: 2, title: 'Micro-trottoir : rendre les transports gratuits ?', lines: [
      ['M1', 'Oh, vous savez, moi, j’habite à la campagne et je ne prends jamais le bus. Je suis juste venu voir ma fille. Il faudrait demander aux gens d’ici, ce sont eux que ça regarde.'],
    ], questions: [stance('la troisième personne', 3, 'He does not live there: “il faudrait demander aux gens d’ici”. He gives no opinion.')] },

    // ---------- C: radio ----------
    { part: 'C', half: 1, title: 'Chronique à la radio', lines: [
      ['M1', 'Bonjour à tous. Ce matin, je voudrais prendre la défense d’un mal-aimé : l’ennui. Nos enfants ont judo le lundi, musique le mardi, natation le mercredi. Nous croyons bien faire. Or une équipe de psychologues a comparé deux groupes. Le premier avait passé une demi-heure à recopier des numéros de téléphone, une tâche parfaitement assommante. Le second, non. Devinez lequel a ensuite trouvé le plus d’idées originales ? Le premier, bien sûr. Un cerveau qui s’ennuie se met à vagabonder, et c’est en vagabondant qu’il invente. Alors, mercredi prochain, offrez à vos enfants un cadeau rare : rien du tout.'],
    ], questions: [{ q: 'Que recommande le chroniqueur aux parents ?', o: ['De laisser du temps libre à leurs enfants', 'D’inscrire leurs enfants à une activité créative', 'De faire recopier des textes à leurs enfants', 'De passer plus de temps avec leurs enfants'], skill: 'idea', why: 'Boredom makes the mind wander and invent. The “cadeau rare : rien du tout” is an afternoon with no activity.' }] },
    { part: 'C', half: 2, title: 'Chronique à la radio', lines: [
      ['F2', 'Chaque année, au mois de janvier, les salles de sport sont pleines, et chaque année, au mois de mars, elles sont vides. On y voit un manque de volonté. Je n’en suis pas si sûre. Regardez comment nous formulons nos résolutions : faire du sport, manger mieux, lire davantage. Ce ne sont pas des projets, ce sont des vœux. Ceux qui réussissent ne sont pas plus courageux que les autres. Ils ont simplement décidé d’un jour, d’une heure et d’un lieu. Marcher vingt minutes le mardi, à midi, dans le parc derrière le bureau : voilà qui ne fait rêver personne, et voilà qui marche.'],
    ], questions: [{ q: 'Selon la chroniqueuse, pourquoi les bonnes résolutions échouent-elles ?', o: ['Elles sont trop vagues', 'Elles sont trop ambitieuses', 'Les gens manquent de courage', 'Les salles de sport sont trop pleines'], skill: 'inference', why: '“Ce ne sont pas des projets, ce sont des vœux.” Those who succeed fix a day, a time and a place. She doubts that willpower is the reason.' }] },
    { part: 'C', half: 1, title: 'Interview à la radio', read: 20, lines: [
      ['M2', 'Amina Benali, vous avez ouvert un restaurant où le menu n’a pas de prix. Chacun paie ce qu’il veut. Vous n’avez pas eu peur ?'],
      ['F1', 'Si, j’en ai perdu le sommeil ! Mon banquier aussi, d’ailleurs. Mais les premiers chiffres nous ont rassurés : en moyenne, les gens donnent quatorze euros, alors qu’un repas m’en coûte onze.'],
      ['M2', 'Et ceux qui ne laissent rien ?'],
      ['F1', 'Il y en a, environ un sur dix. Je ne leur demande jamais d’explication. Ce qui m’a surprise, en revanche, c’est que certains clients n’osent pas revenir, parce qu’ils ont peur de ne pas avoir donné assez.'],
      ['M2', 'Que faites-vous pour eux ?'],
      ['F1', 'J’ai fini par afficher le coût du repas à l’entrée. Depuis, tout le monde est plus à l’aise.'],
    ], questions: [
      { q: 'Quelle est la situation financière du restaurant ?', o: ['Il gagne un peu d’argent sur chaque repas en moyenne', 'Il perd de l’argent chaque jour', 'Il dépend de l’aide de la banque', 'Il a dû augmenter ses prix'], skill: 'inference', why: 'Customers give 14 euros on average, and a meal costs her 11.' },
      { q: 'Pourquoi a-t-elle affiché le coût du repas ?', o: ['Pour rassurer les clients gênés', 'Pour obliger tout le monde à payer', 'Pour attirer une clientèle plus riche', 'Pour répondre à une demande de la banque'], skill: 'inference', why: 'Some customers did not dare to come back for fear of giving too little. Now “tout le monde est plus à l’aise”.' },
    ] },
    { part: 'C', half: 1, title: 'Interview à la radio', read: 20, lines: [
      ['F2', 'Professeur Lambert, vous étudiez les accents. Peut-on vraiment perdre le sien ?'],
      ['M1', 'On peut le mettre de côté, comme un vêtement. Mais dès qu’on se met en colère, ou qu’on téléphone à sa mère, il revient.'],
      ['F2', 'Vos travaux parlent aussi de discrimination.'],
      ['M1', 'Oui. Nous avons envoyé le même message vocal à deux cents employeurs, lu par un seul comédien, avec ou sans accent régional. Avec l’accent, il a été rappelé deux fois moins souvent. Le plus frappant, c’est que les recruteurs, interrogés ensuite, étaient persuadés d’avoir jugé la qualité du discours.'],
      ['F2', 'Ils mentaient ?'],
      ['M1', 'Je ne crois pas. Ils ne s’en rendaient pas compte, et c’est bien ce qui rend le phénomène difficile à combattre.'],
    ], questions: [
      { q: 'Qu’a montré l’expérience du professeur Lambert ?', o: ['L’accent influence les recruteurs', 'Les comédiens changent facilement d’accent', 'Les employeurs rappellent rarement les candidats', 'Un bon discours fait oublier l’accent'], skill: 'idea', why: 'Same message, same actor: with the accent he was called back half as often.' },
      { q: 'Que dit-il de l’attitude des recruteurs ?', o: ['Ils n’avaient pas conscience de leur préjugé', 'Ils ont refusé de répondre aux questions', 'Ils ont menti pour se protéger', 'Ils ont reconnu leur erreur'], skill: 'detail', why: '“Ils ne s’en rendaient pas compte.” He does not think they were lying.' },
    ] },
    { part: 'C', half: 2, title: 'Interview à la radio', read: 20, lines: [
      ['M1', 'Camille Noël, vous avez traversé le pays à pied avec votre fille de neuf ans. Certains vous ont traitée d’irresponsable.'],
      ['F2', 'J’ai reçu des lettres terribles, oui. Mais ces gens imaginaient une aventure extrême. En réalité, nous faisions douze kilomètres par jour, et nous dormions presque toujours chez l’habitant.'],
      ['M1', 'Et l’école ?'],
      ['F2', 'Sa maîtresse a été formidable. La classe suivait notre parcours sur une carte, et Lola écrivait un texte par semaine. Elle qui détestait écrire !'],
      ['M1', 'Qu’est-ce qui a été le plus dur, finalement ?'],
      ['F2', 'Le retour. Se retrouver chacune dans sa chambre, avec une porte entre nous. On a mis des mois à s’y faire.'],
    ], questions: [
      { q: 'Comment Camille répond-elle aux critiques ?', o: ['Le voyage était plus facile qu’on ne le croit', 'Sa fille avait elle-même choisi de partir', 'Elle avait demandé l’avis de médecins', 'Elle regrette d’avoir pris des risques'], skill: 'inference', why: 'People “imaginaient une aventure extrême. En réalité”, short days of 12 km and nights in people’s homes.' },
      { q: 'Qu’est-ce qui a été le plus difficile ?', o: ['Reprendre la vie normale', 'Marcher tous les jours', 'Trouver où dormir', 'Suivre le programme de l’école'], skill: 'detail', why: '“Le retour”: each in her own room again. “On a mis des mois à s’y faire” (to get used to it).' },
    ] },
    { part: 'C', half: 2, title: 'Reportage à la radio', lines: [
      ['F1', 'Il est cinq heures du matin, et sur le port de Kermadec, les pêcheurs ne rapportent plus seulement du poisson. Depuis un an, ils sont payés pour remonter aussi le plastique pris dans leurs filets.'],
      ['M2', 'Avant, on le rejetait à la mer. On n’était pas fiers, mais à terre, il fallait payer pour s’en débarrasser.'],
      ['F1', 'Aujourd’hui, une entreprise locale rachète ces déchets et en fait des montures de lunettes. Quarante tonnes ont déjà été traitées. Une goutte d’eau, reconnaît Yann, patron pêcheur.'],
      ['M2', 'Ça ne nettoiera pas l’océan. Mais mon fils ne voulait pas entendre parler de ce métier. L’autre jour, il m’a demandé à venir.'],
    ], questions: [
      { q: 'Pourquoi les pêcheurs rejetaient-ils le plastique à la mer autrefois ?', o: ['Parce que s’en débarrasser à terre coûtait cher', 'Parce qu’ils ignoraient que c’était polluant', 'Parce que leurs bateaux étaient trop petits', 'Parce que personne ne voulait l’acheter'], skill: 'detail', why: '“À terre, il fallait payer pour s’en débarrasser.” They knew it was wrong: “on n’était pas fiers”.' },
      { q: 'Que veut montrer Yann en parlant de son fils ?', o: ['Le projet redonne une bonne image du métier', 'Le métier de pêcheur est trop dur pour les jeunes', 'Son fils travaille dans l’usine de lunettes', 'Les jeunes pêchent mieux que leurs parents'], skill: 'inference', why: 'His son wanted nothing to do with fishing, and now asks to come along.' },
    ] },

    // ---------- D: other recordings ----------
    { part: 'D', half: 1, title: 'Bulletin météo', lines: [
      ['F1', 'Après une semaine étouffante, la fraîcheur arrive enfin. Les orages éclateront cette nuit dans l’ouest et traverseront le pays demain. Les températures perdront une dizaine de degrés. Ne rangez pas pour autant vos maillots : le soleil et la chaleur reviendront dès lundi.'],
    ], questions: [{ q: 'Quel temps fera-t-il en début de semaine prochaine ?', o: ['Chaud et ensoleillé', 'Frais et nuageux', 'Orageux', 'Très venteux'], skill: 'detail', why: '“Le soleil et la chaleur reviendront dès lundi.” The storms are for tonight and tomorrow.' }] },
    { part: 'D', half: 2, title: 'Conversation au téléphone', lines: [
      ['M1', 'Service des abonnements, bonjour.'],
      ['F2', 'Bonjour. J’ai résilié mon contrat en juin, et je viens encore de payer pour juillet et août.'],
      ['M1', 'Je vois. Votre lettre est arrivée le trois juillet, madame. Le mois de juillet est donc dû. Pour août, en revanche, c’est une erreur de notre part, et vous serez remboursée.'],
      ['F2', 'Bon. J’imagine que je dois m’en contenter.'],
    ], questions: [{ q: 'Quel est le résultat de l’appel ?', o: ['La cliente récupère un mois sur deux', 'La cliente est remboursée de tout', 'La cliente n’obtient rien', 'La cliente garde son contrat'], skill: 'inference', why: 'July is due because the letter came late; August will be paid back. “Je dois m’en contenter”: she accepts it without joy.' }] },
    { part: 'D', half: 1, title: 'Discours', lines: [
      ['F1', 'Chers collègues, trente-quatre ans, cela passe vite. Quand je suis arrivée, on fumait dans les bureaux et on tapait à la machine. J’ai connu sept directeurs, trois déménagements et une infinité de cafés froids. Je pars sans regret, mais pas sans émotion. Et si l’ordinateur du deuxième étage retombe en panne, donnez-lui un petit coup sur la gauche. Cela a toujours marché.'],
    ], questions: [{ q: 'À quelle occasion cette femme parle-t-elle ?', o: ['Son départ à la retraite', 'Son arrivée dans l’entreprise', 'L’ouverture de nouveaux bureaux', 'L’anniversaire d’un directeur'], skill: 'inference', why: 'Thirty-four years in the firm and “je pars sans regret”: it is a farewell speech.' }] },
    { part: 'D', half: 2, title: 'Bulletin d’information', lines: [
      ['M2', 'La ville de Rennac va éteindre ses lampadaires entre une heure et cinq heures du matin. Testée dans trois quartiers, la mesure a fait baisser la facture d’électricité d’un tiers. Contrairement à ce que craignaient certains habitants, la police n’a constaté aucune augmentation des vols. Les abords de l’hôpital et de la gare resteront éclairés.'],
    ], questions: [{ q: 'Quelle crainte ne s’est pas confirmée ?', o: ['Celle d’une hausse de la délinquance', 'Celle d’une hausse des factures', 'Celle d’accidents près de la gare', 'Celle d’une panne à l’hôpital'], skill: 'detail', why: '“Contrairement à ce que craignaient certains habitants”, there was no rise in thefts.' }] },
    { part: 'D', half: 1, title: 'Extrait de cours', lines: [
      ['F2', 'On vous a appris que la pomme de terre avait été adoptée en Europe parce qu’elle était nourrissante. Certes. Mais pendant près de deux siècles, on l’a surtout donnée aux animaux ! On s’en méfiait : elle poussait sous la terre, et on n’en parlait pas dans la Bible. Il a fallu des famines, et un peu de publicité, pour la faire entrer dans les cuisines. Retenez-le : un aliment ne s’impose pas seulement par ses qualités.'],
    ], questions: [{ q: 'Que veut expliquer cette professeure ?', o: ['L’adoption d’un aliment dépend aussi des mentalités', 'La pomme de terre est peu nourrissante', 'Les famines ont été causées par la pomme de terre', 'La publicité trompe les consommateurs'], skill: 'idea', why: 'People distrusted the potato for two centuries: “un aliment ne s’impose pas seulement par ses qualités”.' }] },
    { part: 'D', half: 2, title: 'Conversation entre amis', lines: [
      ['M2', 'Tu as fini par l’acheter, cette maison ?'],
      ['F1', 'Ne m’en parle pas ! On avait signé, on avait choisi les peintures… et la banque a changé d’avis au dernier moment.'],
      ['M2', 'Oh non. Vous devez être furieux.'],
      ['F1', 'Sur le coup, oui. Depuis, on a appris qu’il y avait un problème de toiture. Trente mille euros de travaux ! Alors, tu vois, j’enverrais presque des fleurs à mon banquier.'],
    ], questions: [{ q: 'Comment la femme se sent-elle maintenant ?', o: ['Soulagée', 'En colère', 'Inquiète', 'Jalouse'], skill: 'inference', why: 'She was angry “sur le coup” (at first). The roof would have cost 30,000 euros, so she would almost send her banker flowers.' }] },
    { part: 'D', half: 1, title: 'Chronique santé', lines: [
      ['M1', 'Dix mille pas par jour : ce chiffre, tout le monde le connaît. Peu de gens savent qu’il vient d’une publicité japonaise des années soixante, pour un appareil qui comptait les pas. Les études récentes sont plus encourageantes. Les bénéfices apparaissent dès quatre mille pas, et au-delà de huit mille, ils n’augmentent presque plus. Le plus important, c’est donc de quitter sa chaise, pas d’atteindre un record.'],
    ], questions: [{ q: 'Que dit le chroniqueur du chiffre de dix mille pas ?', o: ['Il n’a pas d’origine scientifique', 'Il est insuffisant pour rester en forme', 'Il a été confirmé par des études récentes', 'Il est dangereux pour certaines personnes'], skill: 'detail', why: 'It comes from “une publicité japonaise”. Studies see benefits from 4,000 steps on.' }] },
    { part: 'D', half: 2, title: 'Extrait de débat', lines: [
      ['F2', 'Mon collègue vous dit que ce musée coûtera douze millions, et il a raison. Il oublie seulement de préciser que l’hôtel de ville en a coûté vingt, et que personne ici ne s’en est plaint. Je ne prétends pas que la culture rapporte de l’argent. Je dis qu’une ville où l’on ne peut que travailler et dormir finit par perdre ses jeunes. Et cela, qui en a calculé le prix ?'],
    ], questions: [{ q: 'Quel est l’argument principal de cette élue ?', o: ['Sans vie culturelle, les jeunes s’en vont', 'Le musée rapportera de l’argent à la ville', 'Le musée coûtera moins cher que prévu', 'L’hôtel de ville était une dépense inutile'], skill: 'idea', why: 'She does not claim it pays: a town where you can only work and sleep “finit par perdre ses jeunes”.' }] },
    { part: 'D', half: 1, title: 'Critique littéraire', lines: [
      ['M2', 'J’ai ouvert ce roman avec méfiance. Encore une histoire de famille, encore un secret, encore une maison au bord de la mer. Et puis, au bout de vingt pages, j’ai cessé de prendre des notes. L’autrice ne cherche jamais à nous surprendre, elle préfère nous faire entendre des voix. Celle de la grand-mère, surtout, m’accompagne encore. Comme quoi, il n’y a pas de sujets usés, il n’y a que des regards fatigués.'],
    ], questions: [{ q: 'Quel est l’avis du critique ?', o: ['Il a été conquis malgré ses doutes', 'Il trouve l’histoire trop banale', 'Il a abandonné sa lecture', 'Il a aimé les nombreuses surprises'], skill: 'inference', why: 'He began “avec méfiance”, then stopped taking notes because he was caught. The book “ne cherche jamais à nous surprendre”.' }] },
    { part: 'D', half: 2, title: 'Commentaire d’une chercheuse', lines: [
      ['F1', 'On m’objecte souvent que les machines traduisent désormais mieux que les étudiants, et qu’il serait donc inutile d’apprendre les langues. C’est confondre le résultat et le chemin. Personne ne renonce à courir sous prétexte que les voitures vont plus vite. Apprendre une langue, c’est découvrir que l’on peut découper le monde autrement. Cela, aucune application ne le fera à votre place, même si, je vous l’accorde, elle vous dépannera très bien à l’hôtel.'],
    ], questions: [{ q: 'Que pense la chercheuse des outils de traduction ?', o: ['Ils sont utiles, mais ne remplacent pas l’apprentissage', 'Ils traduisent moins bien que les étudiants', 'Ils rendent l’étude des langues inutile', 'Ils devraient être interdits aux étudiants'], skill: 'inference', why: 'They help “à l’hôtel”, but learning a language changes how you see the world: “aucune application ne le fera à votre place”.' }] },
  ],
};
