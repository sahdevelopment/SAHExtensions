import { ToastManager } from "../libs/toasts";
import { TabServer, TabClient } from "../libs/tab-networking";
import { Template } from "../libs/template";
import { Steam } from "../libs/steam";
import { Integration } from "../libs/integration";
import { SteamMonitor } from "../libs/steam-monitor";
import { Toast } from "../libs/toast-output.js";
import { Config } from "../libs/global-values";
import { ErrorHandler } from "../libs/error-handler.js";
import { HtmlIntegration } from "../libs/htmlintegration";
import OpenInZohoBtnHTML from "../html/steam-kcc-zoho-btn.html";


export class SteamIntegration extends Integration {
    urlRegex = /https:\/\/studentaanhuis\.steam\.eu\.com\/tm\/.*/;
    abonnementRegex = /Standaard abonnement \| Actief \| [0-9]+\-[0-9]+\-[0-9]+/;
    monitor;
    toasts;
    client;
    server;
    templates;

    Execute() {
        console.log("Steam integration active!");
        //Templates
        this.templates = {
            HOA: {
                Note: new Template(Config.Get("hoa.template.note")),
                Description: new Template(Config.Get("hoa.template.desc")),
                Executed: new Template(Config.Get("hoa.template.exec")),
                Advice: new Template(Config.Get("hoa.template.advice"))
            }
        };
                
        //Toasts
        this.toasts = new ToastManager();
        this.toasts.Initialize();
        Toast.ConnectTo(this.toasts);

        //Communication
        const host = "steam";
        this.client = new TabClient(host);
        this.client.AddOnSendFailedHandler((toHost, _, __) =>  this.toasts.Error(`Kon niet communiceren met ${toHost}, is het tabje open?`));

        this.server = new TabServer(host);

        this.server.Map("fillForm", this.FillForm.bind(this));

        //Open In Zoho KCC Button
        const integration = new HtmlIntegration(OpenInZohoBtnHTML, "openInZohoBtn", () => Steam.GetKCCCampagne(), false);
        integration.OnClick("openInZohoBtn", async() => await this.OpenOrCreateCustomerInZoho());

        //Monitor Steam
        this.monitor = new SteamMonitor();
        this.monitor.OnRecordActivated.AddListener(this.OnRecordOpened.bind(this));
        

        //Enable everything
        this.monitor.Enable();
        this.server.StartListen();
        this.client.Start();
        integration.Enable();
    }

    OnRecordOpened(record) {
        Toast.Info("New Record detected!");
        console.log(record);
    }

    FillForm(req) {
        if(!req || !req.data) {
            ErrorHandler.Error("Invalid fillform request, request == null");
            return;
        }
        if(!req.data.formType || !req.data.formData) {
            ErrorHandler.Error("Invalid fillform request");
            return;
        }
        switch(req.data.formType) {
            case "HOA": this.FillHoaForm(req.data.formData); break;
            case "General": this.FillGeneralDetails(req.data.formData); break;
            default: ErrorHandler.Error(`Deze versie van SAHExtensions ondersteunt fill form aanvragen voor '${req.data.formType}' nog niet!`);
        }
    }

    CheckForAbonnement(customer) {
        const abonnement = customer.customFields["Chargebee abonnementinformatie"];
        let hasAbonnement = false;
        if(abonnement && abonnement.match(this.abonnementRegex)) {
            hasAbonnement = true;
        }
        return hasAbonnement;
    }

    FillGeneralDetails(formData) {
        if(!formData) {
            ErrorHandler.Error("Fillform request bevat geen gegevens.");
            return;
        }

        const customer = formData.customerData;
        if(!customer) {
            ErrorHandler.Error("Fillform request bevat geen klant gegevens.");
            return;
        }

        const record = Steam.GetActiveRecord();
        if(!record) {
            Toast.Error("Geen record open!");
            return;
        }

        const type = Steam.GetRecordType(record);
        if(!type) {
            Toast.Error("Record campagne is undefined!");
            return;
        }
        
        switch(type) {
            case "Hulp op Afstand":
                const hasAbonnement = this.CheckForAbonnement(customer);
                Steam.SetBox(9745, customer.phone);
                Steam.SetBox(9546, customer.cf.cf_customer_number);
                Steam.SetDropdowns({
                    "Klant heeft abonnement": hasAbonnement ? 26 : undefined,
                });
                break;
            case "Klant Contact Center":
                Steam.SetBox(13070, customer.phone);
                Steam.SetBox(14120, customer.cf.cf_customer_number);
                Steam.SetBox(13069, customer.lastName);
                break;
            default:
                Toast.Error(`Records van type ${type} worden niet ondersteund!`);
                return;
        }
        
        Toast.Success("Gegevens ingevuld!");
    }
    
    FillHoaForm(formData) {
        if(!formData) {
            ErrorHandler.Error("Fillform request bevat geen gegevens.");
            return;
        }

        if(!Steam.GetActiveRecord()) {
            Toast.Error("Geen record open!");
            return;
        }

        const appointment = formData.appointmentData;
        const customer = formData.customerData;

        if(!customer) {
            ErrorHandler.Error("HOA Fillform request bevat geen klant gegevens.");
            return;
        }

        if(!appointment) {
            ErrorHandler.Error("HOA Fillform request bevat geen afspraak gegevens.");
            return;
        }

        const hasAbonnement = this.CheckForAbonnement(customer);

        const now = (new Date(Date.now()));
        const templateData = { 
            problem: appointment.appointment.problem, 
            description: appointment.appointment.description, 
            note: appointment.appointment.note, 
            postcode: customer.zip.replace(/[^0-9]*/g, ""), 
            pin: appointment.werkbonPin,
            email: customer.email,
            date: now.toLocaleDateString("nl-nl", { day: "numeric",  month: "long"}),
            time: now.toLocaleTimeString("nl-nl", { hour: "numeric", minute: "numeric" }),
            startTime: appointment.appointment.startTime,
            endTime: appointment.appointment.endTime,
            firstName: customer.firstName,
            lastName: customer.lastName,
            address: `${customer.street}, ${customer.zip} ${customer.city}`,
        };

        Steam.SetBox(9745, customer.phone);
        Steam.SetBox(9546, customer.cf.cf_customer_number);
        Steam.SetBox(14136, appointment.student.studentNumber);
        Steam.SetDropdowns({
            "Werkzaam via": 1402,
            "Type Afspraak": 1404,
            "Klant heeft abonnement": hasAbonnement ? 26 : undefined,
        });
        Steam.SetTextAreas({
            "Notitie voor jezelf": this.templates.HOA.Note.Execute(templateData),
            "Omschrijving probleem": this.templates.HOA.Description.Execute(templateData),
            "Verrichte werkzaamheden": this.templates.HOA.Executed.Execute(templateData),
            "(Vrijblijvend) advies/oplossing:": this.templates.HOA.Advice.Execute(templateData),
        });
        Toast.Success("Gegevens ingevuld!");
    }

    async OpenOrCreateCustomerInZoho() {
        let query = "";
        const phone = Steam.GetBox(13070);
        const customerNumber = Steam.GetBox(14120);
        const lastName = Steam.GetBox(13069);
        if((!phone) && (!customerNumber)) {
            ErrorHandler.Error("Zoeken naar een klant vereist een telefoonnummer of klantnummer.");
            return;
        }
        if(phone) query += `${phone} `;
        if(customerNumber) query += `${customerNumber} `;
        if(lastName) query += `${lastName}`;
        
        if(query.length < 5) {
            ErrorHandler.Error(`Ongeldige zoekopdracht: ${query}`);
            return;
        }

        const request = {
            phone: phone,
            customerNumber: customerNumber,
            lastName: lastName,
            query: query
        };
        
        this.client.SendTabRequest("zoho", "openOrCreateCustomer", request);
        Toast.Info("Verzoek naar zoho verzonden!");
    }
}