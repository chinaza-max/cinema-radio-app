import json
cast={
 "kunle":{"name":"Kunle","role":"Stand-up comedian","model":"toon","skin":"#7a4c2e","hair":"#111111","hairstyle":"short","coat":"#2a9d8f","coat2":"#e9c46a","pants":"#22303c","trim":"#e9c46a","gear":"belt","build":"regular","tag":"#52d1c2","voice":"en-NG-AbeoNeural","rate":1.05},
 "mc":{"name":"Madam Joke","role":"Host","model":"toon","skin":"#5a3825","hair":"#111111","hairstyle":"afro","coat":"#9d4edd","coat2":"#c77dff","pants":"#22223b","trim":"#ffffff","gear":"glasses,scarf","build":"stocky","tag":"#c77dff","voice":"en-NG-EzinneNeural"},
}
def S(sp,text,c,place="stage",time="night",props=None,fx=None,cam=None):
    d={"speaker":sp,"text":text,"characters":c,"place":place,"time":time,"props":props if props is not None else ["mic"]}
    if fx is not None:d["fx"]=fx
    if cam:d["camera"]=cam
    return d
K="kunle";M="mc"
eps=[
("Open Mic Night",[
 S(M,"Good evening, Lagos! Welcome to Open Mic Night. Tonight the room is full, the generator is on, and the jokes are mostly legal. Please welcome Kunle!",["mc:130","kunle:300"],props=["mic"],cam="wide"),
 S(K,"Thank you, thank you. Please, sit down. The light is on, so you are all very excited, and I understand. I also clap when the light comes back.",["kunle:200:shrug","mc:360"],cam="medium"),
 S(K,"Because in Lagos, when the light returns, the whole street shouts together. Up NEPA! Like we just won the World Cup. Sir, it is electricity. It is the bare minimum, but we celebrate it like a miracle.",["kunle:200:point"],cam="medium"),
 S(K,"I came here by danfo. The conductor looks at me and says, Oga, your change is coming. Sir, my change has been coming since twenty nineteen. It is probably stuck in the same traffic as everyone else.",["kunle:200:shrug"],cam="medium"),
 S(K,"And that is the thing about the danfo. The driver and the conductor argue the whole way. Not with each other. With the road. And the road never apologises.",["kunle:200"],cam="close"),
 S("narrator","The audience was laughing now, a big warm wave rolling through the dark.",["kunle:200:laugh"],cam="wide"),
 S(K,"My phone is at two percent. In any other country, two percent means you must hurry. In Nigeria, two percent is a spiritual percentage. It has been two percent for three hours. It is fasting.",["kunle:200:shrug"],cam="medium"),
 S(K,"Now my mother says, Kunle, why are you always on that phone? Mummy, you are on the phone more than me. You have forty seven people in your family WhatsApp group.",["kunle:200:point"],cam="medium"),
]),
("The Flower Does Not Exist",[
 S(K,"And that group has exactly one purpose. Good morning pictures of flowers. My uncle sends a flower at five in the morning. Every single day. A new flower, every day.",["kunle:200"],cam="medium"),
 S(K,"I have lived in this city for thirty years, and I have never seen that flower. Not once. That flower does not exist. My uncle is running a flower company inside his phone.",["kunle:200:shrug"],cam="medium"),
 S(K,"And if you do not reply, he calls. Kunle, did you see the flower? Yes, Uncle. It is a beautiful flower. Which one was your favourite? Uncle, there is only one flower.",["kunle:200:laugh"],cam="medium"),
 S(M,"Ladies and gentlemen, he is doing very well tonight. Kunle, we are told you have a view on jollof.",["mc:120","kunle:300"],cam="wide"),
 S(K,"I do. People argue all day about whose jollof is the best. In my house, there is only one jollof. My mother's. And she remembers who took two plates.",["kunle:200:point"],cam="medium"),
 S(K,"She does not say anything at the table. She just smiles. And then, at Christmas, you are the one who has to wash the pot. Nobody warned me. Jollof has consequences.",["kunle:200"],cam="close"),
 S(K,"A girl once told me, You reply too late. I said, I am so sorry, my data was fighting for its life. She said, That is not an excuse. I said, You have never seen a data bundle at four percent.",["kunle:200:shrug"],cam="medium"),
 S(K,"But the real hero of this country is the generator man. He is not a mechanic. He is a doctor. He listens to the machine, shakes his head slowly, and says, Oga, this one is serious.",["kunle:200:nod"],cam="medium"),
 S(K,"And then he fixes it by hitting it. With a spanner. And the generator wakes up. That is not engineering. That is respect.",["kunle:200:laugh"],cam="wide"),
 S(K,"You have been a wonderful crowd. Go home, call your mother, eat your jollof, and please, if you ever see my uncle's flower, send me the address. Goodnight, Lagos!",["kunle:200","mc:350"],"stage","night",["mic"],["dust"],"wide"),
 S(M,"Kunle, everyone! Give him a big hand. And do not forget to reply to your family WhatsApp group. The flower is waiting.",["mc:200:wave","kunle:320"],cam="wide"),
]),
]
m={"schemaVersion":1,"slug":"open-mic-night","title":"Open Mic Night",
 "synopsis":"A Lagos stand-up night: Kunle takes the stage with jokes about danfo conductors, two-percent phone batteries, a family WhatsApp group and the world's most mysterious flower. Original comedy set in a 3D club with a laughing audience.",
 "credit":"Original comedy script and characters.",
 "genre":"Comedy","style":"cinema","poster":"/posters/open-mic-night.jpg","featured":True,
 "cover":{"place":"stage","time":"night","props":["mic"],"fx":["dust"],"characters":["kunle:200:shrug"],"camera":"wide"},
 "cast":cast,"episodes":[{"title":t,"scenes":s} for t,s in eps]}
json.dump(m,open('seed/movies/open-mic-night.json','w'),indent=2)
print(sum(len(s) for _,s in eps),'scenes')
