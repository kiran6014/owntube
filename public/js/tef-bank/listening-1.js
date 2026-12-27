// An original practice test in the format of the TEF Canada listening test.
// How a test is written: see README, "Adding a TEF test".
const STANCE = ['Tout à fait pour', 'Pour, mais à certaines conditions', 'Tout à fait contre', 'Sans opinion'];
const stance = (who, a, why) => ({ q: `Que pense ${who} ?`, o: STANCE, fixed: true, a, skill: 'inference', why });

export default {
  id: 'listening-1',
  kind: 'listening',
  title: 'Listening 1',
  docs: [
    // ---------- A: conversations and pictures ----------
    { part: 'A', half: 1, lines: [
      ['F1', 'Bonjour monsieur, je voudrais deux baguettes et une tarte aux pommes, s’il vous plaît.'],
      ['M1', 'Désolé, je n’ai plus de tarte aux pommes. Il me reste des tartes aux fraises.'],
      ['F1', 'Alors, juste les deux baguettes. Je prendrai un gâteau au supermarché.'],
      ['M1', 'Très bien. Deux euros quarante, s’il vous plaît.'],
    ], questions: [{ q: 'Qu’est-ce que la cliente achète dans ce magasin ?', pictures: true, o: ['🥖🥖', '🥖🥧', '🍓🥧', '🎂'], alt: ['two baguettes', 'a baguette and a pie', 'a strawberry tart', 'a cake'], skill: 'detail', why: 'There is no apple tart left, so she takes “juste les deux baguettes”. She will buy the cake somewhere else.' }] },
    { part: 'A', half: 2, lines: [
      ['M2', 'Tu viens au bureau en voiture demain ?'],
      ['F2', 'Non, elle est encore au garage. Et le bus est en grève.'],
      ['M2', 'Je peux passer te prendre en moto, si tu veux.'],
      ['F2', 'C’est gentil, mais j’ai trop peur ! Je vais ressortir mon vieux vélo.'],
    ], questions: [{ q: 'Comment la femme va-t-elle aller au bureau demain ?', pictures: true, o: ['🚲', '🚗', '🏍️', '🚌'], alt: ['by bicycle', 'by car', 'by motorbike', 'by bus'], skill: 'detail', why: 'The car is at the garage, the bus is on strike and she is afraid of the motorbike: “je vais ressortir mon vieux vélo”.' }] },
    { part: 'A', half: 1, lines: [
      ['F2', 'Alors, ces vacances ? Vous êtes retournés à la mer ?'],
      ['M1', 'On voulait, mais tout était complet. Finalement, on a loué un chalet, là-haut, au-dessus du lac.'],
      ['F2', 'Et vous avez pu vous baigner ?'],
      ['M1', 'Dans une eau à douze degrés ? Non ! On a marché tous les jours sur les sentiers.'],
    ], questions: [{ q: 'Quelle image correspond aux vacances de l’homme ?', pictures: true, o: ['🥾⛰️', '🏖️☀️', '🏊💦', '⛷️❄️'], alt: ['hiking in the mountains', 'the beach', 'swimming', 'skiing'], skill: 'detail', why: 'The sea was full. They rented a chalet above the lake and walked every day. The water was too cold to swim.' }] },
    { part: 'A', half: 2, lines: [
      ['F1', 'Il me faut un cadeau pour les soixante ans de mon père.'],
      ['M2', 'Un livre ? Il lit beaucoup.'],
      ['F1', 'Il en a plein qu’il n’a jamais ouverts. J’avais pensé à une montre, mais c’est hors de prix.'],
      ['M2', 'Et des places de concert ? Vous pourriez y aller ensemble.'],
      ['F1', 'Ah, ça, c’est une idée ! Je regarde le programme ce soir.'],
    ], questions: [{ q: 'Quel cadeau la femme va-t-elle probablement choisir ?', pictures: true, o: ['🎟️🎶', '📚', '⌚', '👔'], alt: ['concert tickets', 'books', 'a watch', 'a shirt and tie'], skill: 'inference', why: 'He has too many books and the watch is “hors de prix” (far too expensive). She likes the idea of concert tickets: “ça, c’est une idée !”' }] },

    // ---------- B: announcements ----------
    { part: 'B', half: 1, title: 'Annonce', lines: [
      ['F1', 'Votre attention, s’il vous plaît. Le train numéro huit mille quatre cent douze à destination de Lyon partira voie sept, et non voie trois. Le départ est toujours prévu à quatorze heures dix. Les voyageurs sont priés de se rendre immédiatement sur le nouveau quai.'],
    ], questions: [{ q: 'Qu’est-ce qui a changé ?', o: ['Le quai de départ', 'L’heure de départ', 'La destination du train', 'Le numéro du train'], skill: 'detail', why: '“Voie sept, et non voie trois”: only the platform changes. The time is “toujours prévu à quatorze heures dix”.' }] },
    { part: 'B', half: 2, title: 'Annonce', lines: [
      ['M1', 'Chers clients, votre magasin fermera ses portes dans quinze minutes. Nous vous invitons à terminer vos achats et à vous diriger vers les caisses. Nous vous rappelons qu’exceptionnellement, nous serons ouverts dimanche, de neuf heures à treize heures. Merci de votre visite.'],
    ], questions: [{ q: 'Que doivent faire les clients maintenant ?', o: ['Aller payer leurs achats', 'Sortir par une autre porte', 'Revenir dans quinze minutes', 'Attendre l’ouverture des caisses'], skill: 'detail', why: 'The shop closes in 15 minutes, so customers should finish and “se diriger vers les caisses” (go to the checkouts).' }] },
    { part: 'B', half: 1, title: 'Annonce', lines: [
      ['F2', 'Mesdames et messieurs, nous traversons une zone de turbulences. Veuillez regagner votre siège et attacher votre ceinture. Le service des boissons est interrompu et reprendra dès que possible. Les toilettes ne sont pas accessibles pour le moment.'],
    ], questions: [{ q: 'Où entend-on cette annonce ?', o: ['Dans un avion', 'Dans un théâtre', 'Dans une gare', 'Dans un restaurant'], skill: 'inference', why: '“Zone de turbulences”, “siège” and “ceinture” (seat belt) belong together on a plane.' }] },
    { part: 'B', half: 2, title: 'Annonce', lines: [
      ['M2', 'La mairie informe les habitants que l’eau sera coupée mardi, de huit heures à midi, dans tout le quartier de la gare, en raison de travaux sur les canalisations. Il est conseillé de faire des réserves la veille. Au retour de l’eau, laissez couler le robinet quelques minutes avant de boire.'],
    ], questions: [{ q: 'Quel conseil donne-t-on pour lundi ?', o: ['Garder de l’eau chez soi', 'Laisser couler le robinet', 'Éviter le quartier de la gare', 'Téléphoner à la mairie'], skill: 'detail', why: 'The water is cut on Tuesday. “La veille” is the day before, Monday: “faire des réserves”. Letting the tap run is for later, when the water is back.' }] },
    { part: 'B', half: 1, title: 'Annonce', lines: [
      ['F1', 'Bienvenue au musée des Sciences. En raison d’une forte affluence, l’attente pour l’exposition sur les dinosaures est actuellement d’une heure et demie. Nous vous suggérons de commencer votre visite par les collections permanentes, au premier étage, où l’accès est immédiat. Votre billet reste valable toute la journée.'],
    ], questions: [{ q: 'Quel est le but de cette annonce ?', o: ['Proposer un autre ordre de visite', 'Annoncer la fermeture d’une exposition', 'Vendre des billets pour les dinosaures', 'Demander aux visiteurs de sortir'], skill: 'idea', why: 'There is a long wait, so the museum suggests to “commencer votre visite par les collections permanentes”. Nothing is closed.' }] },

    // ---------- B: voicemails ----------
    { part: 'B', half: 2, title: 'Message sur répondeur', lines: [
      ['F2', 'Bonjour, ici le cabinet du docteur Morel. Je vous appelle au sujet de votre rendez-vous de jeudi à dix heures. Le docteur doit s’absenter ce jour-là. Pouvez-vous venir vendredi à la même heure ? Rappelez-nous pour confirmer. Merci, au revoir.'],
    ], questions: [{ q: 'Pourquoi cette personne appelle-t-elle ?', o: ['Pour déplacer un rendez-vous', 'Pour confirmer un rendez-vous', 'Pour donner des résultats', 'Pour demander un paiement'], skill: 'idea', why: 'The doctor is away on Thursday, so she proposes Friday at the same time. The patient confirms, not the caller.' }] },
    { part: 'B', half: 1, title: 'Message sur répondeur', lines: [
      ['M1', 'Salut Karim, c’est Paul. Je suis devant le cinéma, et la salle est déjà pleine pour le film de vingt heures. Il reste des places à vingt-deux heures, mais c’est un peu tard pour moi. Je propose plutôt qu’on aille dîner, et on verra le film demain. Dis-moi vite !'],
    ], questions: [{ q: 'Que propose Paul pour ce soir ?', o: ['D’aller au restaurant', 'De voir le film plus tard', 'De choisir un autre film', 'De rentrer à la maison'], skill: 'detail', why: '“Qu’on aille dîner, et on verra le film demain.” The 10 p.m. showing is too late for him.' }] },
    { part: 'B', half: 2, title: 'Message sur répondeur', lines: [
      ['F1', 'Madame Lefèvre, bonjour, Agence du Parc. Le propriétaire de l’appartement que vous avez visité samedi a bien reçu votre dossier. Il est très intéressé, mais il lui manque votre dernier bulletin de salaire. Si vous nous l’envoyez aujourd’hui, vous pourrez signer le bail dès lundi.'],
    ], questions: [{ q: 'Que doit faire madame Lefèvre ?', o: ['Envoyer un document', 'Visiter un appartement', 'Payer le premier loyer', 'Rencontrer le propriétaire'], skill: 'detail', why: 'Her file lacks the last “bulletin de salaire” (pay slip): “si vous nous l’envoyez aujourd’hui…”. The visit was on Saturday.' }] },
    { part: 'B', half: 1, title: 'Message sur répondeur', lines: [
      ['M2', 'Bonjour, service client de Meublexpress. Votre canapé est arrivé dans notre entrepôt, mais nous avons constaté que le tissu est abîmé sur un côté. Nous pouvons vous le livrer tout de suite avec une remise de vingt pour cent, ou en commander un neuf, avec un délai de trois semaines. Merci de nous indiquer votre préférence.'],
    ], questions: [{ q: 'Quel est le problème ?', o: ['Le canapé a un défaut', 'Le canapé n’est pas arrivé', 'Le canapé coûte plus cher', 'Le canapé n’est pas de la bonne couleur'], skill: 'detail', why: '“Le tissu est abîmé sur un côté”: the fabric is damaged. The sofa has arrived, and it would cost less, not more.' }] },
    { part: 'B', half: 2, title: 'Message sur répondeur', lines: [
      ['F2', 'Coucou Hélène, c’est maman. Écoute, ne t’inquiète pas, tout va bien. Je voulais juste te dire que ton père a retrouvé tes clés. Elles étaient dans la poche de son manteau, tu te rends compte ? Et toi qui as fait changer la serrure hier ! Bon, on en rira un jour. Je t’embrasse.'],
    ], questions: [{ q: 'Que comprend-on dans ce message ?', o: ['Hélène a payé une nouvelle serrure pour rien', 'Hélène a perdu les clés de ses parents', 'Le père d’Hélène a eu un accident', 'Hélène doit aller chercher un manteau'], skill: 'inference', why: 'The keys were in her father’s coat all the time, but she had the lock changed yesterday, for nothing. “On en rira un jour” shows it is annoying now.' }] },

    // ---------- B: street interviews ----------
    { part: 'B', half: 1, title: 'Micro-trottoir : interdire les voitures dans le centre-ville ?', lines: [
      ['M1', 'Interdire les voitures en centre-ville ? Il était temps ! On respire mal, on ne s’entend plus parler, et les enfants ne peuvent pas jouer dehors. Qu’ils le fassent dès demain, moi, je signe.'],
    ], questions: [stance('la première personne', 0, '“Il était temps !” (about time) and “moi, je signe”: he is fully for it and sets no condition.')] },
    { part: 'B', half: 1, title: 'Micro-trottoir : interdire les voitures dans le centre-ville ?', lines: [
      ['F1', 'Écoutez, l’idée me plaît, mais il faut d’abord des bus plus fréquents, et des parkings à l’entrée de la ville. Tant que ce n’est pas prêt, on ne peut pas demander aux gens de laisser leur voiture.'],
    ], questions: [stance('la deuxième personne', 1, '“L’idée me plaît, mais il faut d’abord…”: yes, once there are more buses and car parks.')] },
    { part: 'B', half: 1, title: 'Micro-trottoir : interdire les voitures dans le centre-ville ?', lines: [
      ['M2', 'Encore une décision de gens qui habitent à cinq minutes de leur travail ! Moi, je suis artisan, j’ai deux cents kilos de matériel. Même avec tous les bus du monde, c’est impensable. On veut tuer les petits métiers, voilà.'],
    ], questions: [stance('la troisième personne', 2, '“Même avec tous les bus du monde, c’est impensable”: no condition would change his mind.')] },
    { part: 'B', half: 2, title: 'Micro-trottoir : la semaine de quatre jours', lines: [
      ['F2', 'La semaine de quatre jours ? Franchement, je suis à la retraite depuis dix ans, alors vous savez… Les uns disent que c’est formidable, les autres que c’est une catastrophe. Je ne saurais pas vous dire qui a raison.'],
    ], questions: [stance('la première personne', 3, 'She reports what others say and ends with “je ne saurais pas vous dire qui a raison”: no opinion.')] },
    { part: 'B', half: 2, title: 'Micro-trottoir : la semaine de quatre jours', lines: [
      ['M1', 'Moi, on me l’a proposée. Sauf qu’il fallait faire les mêmes heures en quatre jours, donc finir à vingt heures. Dans ces conditions, non merci. Mais avec moins d’heures et le même salaire, je dis oui tout de suite.'],
    ], questions: [stance('la deuxième personne', 1, 'He refuses ten-hour days, but “avec moins d’heures et le même salaire, je dis oui”.')] },
    { part: 'B', half: 2, title: 'Micro-trottoir : la semaine de quatre jours', lines: [
      ['F1', 'Dans mon entreprise, on l’a depuis un an. Au début, j’avais des doutes, je l’avoue. Eh bien, aujourd’hui, pour rien au monde je ne reviendrais en arrière. Tout le monde devrait y passer.'],
    ], questions: [stance('la troisième personne', 0, 'Her doubts are in the past. Now “pour rien au monde je ne reviendrais en arrière” and “tout le monde devrait y passer”.')] },

    // ---------- C: radio ----------
    { part: 'C', half: 1, title: 'Chronique à la radio', lines: [
      ['F1', 'Et maintenant, notre chronique bien-être. Vous dormez mal ? Vous accusez votre matelas, votre voisin, la pleine lune ? Avant de dépenser une fortune, regardez plutôt votre table de nuit. D’après une enquête, deux personnes sur trois consultent leur téléphone dans les dix minutes qui précèdent le coucher. Or la lumière de l’écran n’est pas la seule coupable. Ce qui nous tient éveillés, c’est surtout ce qu’on y lit : un message du bureau, une mauvaise nouvelle, une dispute en ligne. Mon conseil est simple : laissez-le dormir dans une autre pièce. Et achetez un vrai réveil. Le mien m’a coûté neuf euros, et il n’a jamais reçu un seul courriel.'],
    ], questions: [{ q: 'Selon la chroniqueuse, qu’est-ce qui empêche surtout de dormir ?', o: ['Le contenu des messages qu’on lit', 'La lumière de l’écran', 'Un matelas de mauvaise qualité', 'Le bruit du réveil'], skill: 'detail', why: '“Ce qui nous tient éveillés, c’est surtout ce qu’on y lit.” The light of the screen is “pas la seule coupable”, so it is not the main reason.' }] },
    { part: 'C', half: 2, title: 'Chronique à la radio', lines: [
      ['M2', 'Aujourd’hui, parlons de ces applications qui promettent de sauver les invendus des boulangeries et des supermarchés. Le principe, vous le connaissez : pour quatre euros, vous récupérez un panier surprise en fin de journée. Bravo, on jette moins. Mais j’ai voulu faire mes comptes. En un mois, j’ai rapporté chez moi onze paniers. Dedans, il y avait vingt-trois viennoiseries que je n’aurais jamais achetées. J’en ai mangé la moitié, j’ai pris deux kilos, et le reste… a fini dans ma propre poubelle. Autrement dit, je n’ai pas supprimé le gaspillage, je l’ai déménagé.'],
    ], questions: [{ q: 'Quelle critique le chroniqueur fait-il à ces applications ?', o: ['Elles peuvent déplacer le gaspillage chez le client', 'Elles proposent des produits dangereux', 'Leurs paniers sont trop chers', 'Les magasins n’y gagnent pas assez d’argent'], skill: 'inference', why: 'Half of what he bought ended in his own bin: “je n’ai pas supprimé le gaspillage, je l’ai déménagé” (I moved it).' }] },
    { part: 'C', half: 1, title: 'Interview à la radio', read: 20, lines: [
      ['F2', 'Julien Mercier, vous étiez ingénieur, et vous voilà apiculteur, avec cent vingt ruches. Qu’est-ce qui vous a décidé ?'],
      ['M1', 'On imagine souvent un grand ras-le-bol, un burn-out. Pas du tout. J’aimais mon métier. Mais mon grand-père m’a laissé ses ruches, et je m’en occupais le week-end. Un jour, je me suis rendu compte que je passais la semaine à attendre le samedi.'],
      ['F2', 'Et financièrement ?'],
      ['M1', 'Les trois premières années, c’est le salaire de ma femme qui nous a fait vivre, il faut le dire. Aujourd’hui, le miel seul ne suffirait toujours pas. Ce sont les formations que je donne aux débutants qui équilibrent mes comptes.'],
      ['F2', 'Un conseil à ceux qui en rêvent ?'],
      ['M1', 'Commencez avec deux ruches et gardez votre emploi. Les abeilles se chargeront de vous dire si vous êtes fait pour ça.'],
    ], questions: [
      { q: 'Pourquoi Julien a-t-il changé de métier ?', o: ['Il s’est découvert une passion plus forte', 'Il était épuisé par son travail', 'Il a perdu son emploi d’ingénieur', 'Il voulait gagner davantage'], skill: 'inference', why: 'He liked his job and had no burn-out. He noticed that he “passait la semaine à attendre le samedi”, the day with his bees.' },
      { q: 'Grâce à quoi son activité est-elle rentable aujourd’hui ?', o: ['Aux cours qu’il donne', 'À la vente de son miel', 'Au salaire de sa femme', 'À l’héritage de son grand-père'], skill: 'detail', why: '“Ce sont les formations que je donne aux débutants qui équilibrent mes comptes.” His wife’s salary helped in the first three years only.' },
    ] },
    { part: 'C', half: 1, title: 'Interview à la radio', read: 20, lines: [
      ['M2', 'Sophie Tremblay, votre association apprend aux personnes âgées à se servir d’internet. Quel est le principal obstacle ? L’âge ?'],
      ['F1', 'Non, c’est la honte. Beaucoup arrivent en disant : je suis nulle. En fait, elles ont surtout été aidées par des enfants pressés, qui prennent la souris et font tout à leur place.'],
      ['M2', 'Et vous, comment procédez-vous ?'],
      ['F1', 'Nous, nous gardons les mains dans le dos ! C’est la règle pour les bénévoles. On explique, on attend, on recommence. Et on part toujours d’un besoin réel : prendre un rendez-vous, voir la photo d’un petit-fils.'],
      ['M2', 'De quoi avez-vous besoin aujourd’hui ?'],
      ['F1', 'On nous offre plus d’ordinateurs qu’il n’en faut. Ce qui manque, ce sont des gens disponibles deux heures par semaine.'],
    ], questions: [
      { q: 'Quelle règle les bénévoles doivent-ils respecter ?', o: ['Ne pas faire les choses à la place des élèves', 'Ne jamais répéter une explication', 'Travailler avec les enfants des élèves', 'Commencer par les exercices les plus simples'], skill: 'inference', why: '“Nous gardons les mains dans le dos” (hands behind our backs): they explain and wait, and do not take the mouse.' },
      { q: 'De quoi l’association manque-t-elle ?', o: ['De bénévoles', 'D’ordinateurs', 'De locaux', 'D’élèves'], skill: 'detail', why: '“Ce qui manque, ce sont des gens disponibles deux heures par semaine.” They have more computers than they need.' },
    ] },
    { part: 'C', half: 2, title: 'Interview à la radio', read: 20, lines: [
      ['F1', 'Marc Delaunay, vous publiez un livre sur le silence. N’est-ce pas un luxe de citadin fatigué ?'],
      ['M2', 'C’est ce que je croyais aussi. Puis j’ai enquêté dans des usines, dans des cantines scolaires, et j’ai constaté que ceux qui subissent le plus de bruit sont ceux qui gagnent le moins. Le silence est mal réparti, voilà mon sujet.'],
      ['F1', 'Vous proposez donc des lois plus sévères ?'],
      ['M2', 'Elles existent déjà, et personne ne les applique. Je voudrais plutôt qu’on y pense avant de construire. Dans une cantine, un plafond qui absorbe le son coûte à peine plus cher, à condition de le prévoir dès le départ.'],
    ], questions: [
      { q: 'Quelle est l’idée principale du livre de Marc Delaunay ?', o: ['Face au bruit, nous ne sommes pas égaux', 'Le silence est un luxe inutile', 'Les villes sont plus bruyantes qu’avant', 'Le bruit rend les ouvriers malades'], skill: 'idea', why: 'Those who earn least suffer the most noise: “Le silence est mal réparti, voilà mon sujet.”' },
      { q: 'Quelle solution défend-il ?', o: ['Penser au bruit dès la conception des bâtiments', 'Voter des lois plus sévères', 'Interdire les cantines trop grandes', 'Augmenter le salaire des ouvriers'], skill: 'detail', why: 'The laws exist already. He wants people to think of noise “avant de construire”, “dès le départ”.' },
    ] },
    { part: 'C', half: 2, title: 'Reportage à la radio', lines: [
      ['F2', 'À Saint-Aubin, neuf cents habitants, la dernière épicerie avait fermé il y a quatre ans. Depuis mars, elle a rouvert, mais sans épicier. Les clients entrent avec une carte, se servent et paient seuls à une borne, de six heures à vingt-deux heures.'],
      ['M1', 'Au départ, on nous prédisait des vols tous les jours. Résultat : trois incidents en huit mois.'],
      ['F2', 'C’est ce que confie le maire, qui a investi quatre-vingt mille euros dans le projet. Les habitants, eux, apprécient les horaires. Mais Odette, quatre-vingt-un ans, fait la moue.'],
      ['F1', 'C’est pratique, d’accord. Seulement moi, à l’épicerie, j’y allais aussi pour causer.'],
      ['F2', 'La commune l’a entendue : deux matins par semaine, une employée tient désormais un coin café au milieu des rayons.'],
    ], questions: [
      { q: 'Qu’est-ce qui est particulier dans cette épicerie ?', o: ['On y fait ses courses sans vendeur', 'Elle ne vend que des produits locaux', 'Elle est ouverte jour et nuit', 'Elle est gérée par les habitants'], skill: 'idea', why: 'It reopened “sans épicier”: customers serve themselves and pay at a machine. It is open from 6 to 22, not all night.' },
      { q: 'Que regrette Odette ?', o: ['Le contact avec les autres', 'Les prix d’autrefois', 'Les horaires d’ouverture', 'Le manque de sécurité'], skill: 'inference', why: '“J’y allais aussi pour causer” (to chat). That is why the village added a coffee corner.' },
    ] },

    // ---------- D: other recordings ----------
    { part: 'D', half: 1, title: 'Bulletin d’information', lines: [
      ['M2', 'Le parc naturel des Trois Vallées limitera cet été le nombre de visiteurs à deux mille par jour. L’entrée restera gratuite, mais il faudra réserver en ligne au moins la veille. Cette mesure, testée l’an dernier pendant deux semaines, avait permis de réduire de moitié les déchets et les embouteillages.'],
    ], questions: [{ q: 'Quelle est la nouveauté de cet été ?', o: ['La réservation obligatoire', 'Une entrée payante', 'La fermeture pendant deux semaines', 'Des parkings plus grands'], skill: 'detail', why: '“Il faudra réserver en ligne au moins la veille.” Entry stays free. The two weeks were last year’s test.' }] },
    { part: 'D', half: 2, title: 'Extrait de réunion', lines: [
      ['F1', 'Merci d’être venus. Je vais être directe : les chiffres du trimestre sont bons, meilleurs que prévu, même. Mais ils reposent sur un seul client, qui représente à lui seul soixante pour cent de nos ventes. S’il s’en va, nous sommes en danger. Je ne vous demande donc pas de vendre plus, je vous demande de vendre à d’autres.'],
    ], questions: [{ q: 'Quel est l’objectif fixé par la directrice ?', o: ['Trouver de nouveaux clients', 'Augmenter le total des ventes', 'Réduire les dépenses', 'Garder le client principal à tout prix'], skill: 'idea', why: '“Je ne vous demande pas de vendre plus, je vous demande de vendre à d’autres”: one client is 60% of sales, which is a risk.' }] },
    { part: 'D', half: 1, title: 'Visite guidée', lines: [
      ['M1', 'Nous voici devant la tour. On raconte souvent qu’elle servait à surveiller les ennemis. C’est une belle histoire, mais regardez : aucune ouverture vers la vallée ! En réalité, elle abritait les réserves de sel, le produit le plus précieux de la ville. Autrement dit, ce qu’on craignait, ce n’étaient pas les soldats, c’étaient les voleurs.'],
    ], questions: [{ q: 'À quoi servait vraiment la tour ?', o: ['À protéger une marchandise', 'À surveiller la vallée', 'À loger des soldats', 'À enfermer des voleurs'], skill: 'detail', why: '“En réalité, elle abritait les réserves de sel.” The watchtower story is only a legend: it has no window towards the valley.' }] },
    { part: 'D', half: 2, title: 'Conseils d’un spécialiste', lines: [
      ['F2', 'On me demande sans cesse quel est le meilleur sport pour le dos. La natation ? Le yoga ? Je réponds toujours la même chose : celui que vous pratiquerez encore dans six mois. Un mouvement parfait, abandonné au bout de trois semaines, ne soigne personne. Alors, si vous n’aimez que la danse, dansez !'],
    ], questions: [{ q: 'Selon la spécialiste, comment choisir son sport ?', o: ['Selon le plaisir qu’on y prend', 'Selon la qualité des mouvements', 'Selon l’avis de son médecin', 'Selon l’état de son dos'], skill: 'inference', why: 'The best sport is “celui que vous pratiquerez encore dans six mois”: one you like, so “si vous n’aimez que la danse, dansez !”' }] },
    { part: 'D', half: 1, title: 'Conversation au travail', lines: [
      ['F1', 'Alors, ton entretien avec la directrice ?'],
      ['M2', 'Elle m’a dit que mon travail était remarquable, que j’étais un pilier de l’équipe, et tout et tout.'],
      ['F1', 'Et l’augmentation ?'],
      ['M2', 'On en reparlera l’année prochaine. Comme l’année dernière.'],
      ['F1', 'Ah. Les compliments, ça ne coûte rien, évidemment.'],
    ], questions: [{ q: 'Quel est le résultat de l’entretien ?', o: ['L’homme n’a pas obtenu ce qu’il voulait', 'L’homme va être augmenté cette année', 'L’homme a reçu des critiques', 'L’homme va changer d’équipe'], skill: 'inference', why: 'Only compliments: the raise is put off “l’année prochaine. Comme l’année dernière.”' }] },
    { part: 'D', half: 2, title: 'Bulletin d’information', lines: [
      ['F2', 'Après trois semaines de conflit, les conducteurs de tramway ont voté la reprise du travail. La direction accepte d’embaucher quarante personnes d’ici à décembre. En revanche, elle n’a pas cédé sur les salaires, qui seront discutés à l’automne. Les syndicats parlent d’une première étape et n’excluent pas un nouveau mouvement.'],
    ], questions: [{ q: 'Qu’est-ce que les grévistes ont obtenu ?', o: ['Des recrutements', 'Une hausse de salaire', 'Des horaires plus courts', 'Le départ de la direction'], skill: 'detail', why: 'Management agrees to “embaucher quarante personnes”, but “n’a pas cédé sur les salaires” (did not give in).' }] },
    { part: 'D', half: 1, title: 'Extrait de conférence', lines: [
      ['M1', 'Nous croyons que nos souvenirs sont des photographies rangées dans un album. Or, chaque fois que nous racontons un événement, nous le reconstruisons, et c’est cette nouvelle version que nous gardons. Plus un souvenir est raconté, plus il est donc transformé. Paradoxalement, les moments dont nous parlons le plus sont peut-être ceux que nous connaissons le moins bien.'],
    ], questions: [{ q: 'Que se passe-t-il quand on raconte souvent un souvenir ?', o: ['Il s’éloigne de la réalité', 'Il devient plus précis', 'Il finit par être oublié', 'Il provoque plus d’émotion'], skill: 'idea', why: '“Plus un souvenir est raconté, plus il est transformé.” The speaker stresses the paradox at the end.' }] },
    { part: 'D', half: 2, title: 'Critique de film', lines: [
      ['F1', 'Sur le papier, tout y était : un grand réalisateur, une actrice adorée du public, un budget colossal. Et la première demi-heure tient ses promesses. Ensuite, on regarde sa montre. Le scénario tourne en rond, les personnages expliquent tout ce qu’on avait déjà compris. Restent des images superbes, qu’on aurait volontiers accrochées au mur, plutôt que de les suivre pendant près de trois heures.'],
    ], questions: [{ q: 'Que pense la critique de ce film ?', o: ['Il est beau mais ennuyeux', 'Il est réussi du début à la fin', 'Il est difficile à comprendre', 'Il est mal joué'], skill: 'inference', why: '“On regarde sa montre” and “le scénario tourne en rond” mean boredom, but the images are “superbes”.' }] },
    { part: 'D', half: 1, title: 'Débat', lines: [
      ['M2', 'On accuse les jeunes de ne plus lire. Regardez-les pourtant : ils lisent du matin au soir, des messages, des articles, des histoires entières sur leur téléphone. Ce qui a changé, ce n’est pas la quantité, c’est la durée d’attention qu’ils accordent à un même texte. Alors cessons de compter les livres vendus, et demandons-nous plutôt comment leur redonner du temps.'],
    ], questions: [{ q: 'Quel est le point de vue de cet homme ?', o: ['Les jeunes lisent, mais de façon plus morcelée', 'Les jeunes ne s’intéressent plus à la lecture', 'Les jeunes devraient acheter plus de livres', 'Il faut interdire les téléphones aux jeunes'], skill: 'inference', why: 'They read all day, but the “durée d’attention” for one text is shorter. He rejects the claim that they no longer read.' }] },
    { part: 'D', half: 2, title: 'Chronique économique', lines: [
      ['F2', 'Réparer plutôt que jeter : tout le monde applaudit. Pourtant, quand un grille-pain neuf vaut vingt-cinq euros et sa réparation trente, le discours ne pèse pas lourd. L’aide versée par l’État corrige un peu ce déséquilibre, à condition de la connaître : huit consommateurs sur dix en ignorent l’existence. Avant d’accuser les gens de gaspiller, il faudrait peut-être commencer par les informer.'],
    ], questions: [{ q: 'D’après la journaliste, pourquoi l’aide de l’État est-elle peu efficace ?', o: ['Peu de gens savent qu’elle existe', 'Son montant est trop faible', 'Les réparateurs la refusent', 'Les consommateurs préfèrent le neuf'], skill: 'detail', why: '“Huit consommateurs sur dix en ignorent l’existence”: eight out of ten do not know about it, hence “commencer par les informer”.' }] },
  ],
};
