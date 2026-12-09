import { Integration } from "../libs/integration";
import { TabServer, TabClient } from "../libs/tab-networking";
import { HtmlIntegration } from "../libs/htmlintegration";
import { TamperMonkey as TM } from "../libs/tampermonkey";
import { Nexus } from "../libs/nexus";
import { Clipboard } from "../libs/clipboard";
import { ToastManager } from "../libs/toasts";
import { Toast } from "../libs/toast-output.js";
import { ErrorHandler } from "../libs/error-handler.js";
import NexusHtml from "../html/nexus.html";
import NexusAppointmentHtml from "../html/nexusAppointment.html";
import NexusCss from "../css/nexus.css";

export class NexusIntegration extends Integration {
    urlRegex = /https:\/\/app\.studentaanhuis\.nl.*/;
    client;
    server;
    toastManager;

    Execute() {
        console.log("Nexus integration active!");

        //Toasts
        this.toastManager = new ToastManager();
        this.toastManager.Initialize();
        Toast.ConnectTo(this.toastManager);

        //Communication
        const host = "nexus";
        this.client = new TabClient(host);
        this.client.AddOnSendFailedHandler((toHost, path, payload) =>  ErrorHandler.Error(`Kon niet communiceren met ${toHost}, is het tabje open?`));

        this.server = new TabServer(host);
        this.server.Map("error", req => ErrorHandler.Error(req.data.message));
        
        //Integration
        TM.AddStyle(NexusCss);
        
        this.AppointmentPageIntegration();

        const integration = new HtmlIntegration(NexusHtml, "nexus-integrations", () => {
            const dialog = Nexus.GetDialog();
            if(!dialog) return undefined;
            return Nexus.GetContainer(dialog);
        }, true);

        integration.OnClick("toSteamBtn", async () => await this.SendDetailsToSteam());
        integration.OnClick("toZohoBtn", async () => await this.OpenCustomerZoho());
        integration.OnClick("copyPostalBtn", () => {
            const postalNums = Nexus.GetPostalCodeNums(Nexus.GetDialog());
            if(postalNums) {
                Clipboard.Copy(postalNums);
                Toast.Success("Postcode cijfers gekopieerd!");
            } else ErrorHandler.Error("Kon postcode cijfers niet kopiëren.");
        });
        integration.OnClick("copyPinBtn", () => {
            const pin = Nexus.GetPin(Nexus.GetDialog());
            if(pin) {
                Clipboard.Copy(pin);
                Toast.Success("Pin gekopieerd!");
            } else ErrorHandler.Error("Kon werkbon pin niet kopiëren.");
        });

        //Color appointments
        if(window.location.href.match(/https:\/\/app\.studentaanhuis\.nl\/appointments\/new\/.+/) || 
        window.location.href.match(/https:\/\/app\.studentaanhuis\.nl\/appointments\?ticket=.+/)) this.ColorAppointmentOptions();

        this.client.Start();
        this.server.StartListen();
        integration.Enable();
    }

    AppointmentPageIntegration() {
        const integration = new HtmlIntegration(NexusAppointmentHtml, "nexus-integrations-appointment", () => {
            const container = document.querySelector("#app > main > div > div.flex > section > div.flex.flex-col.gap-8")?.children[0];
            if(!container) return undefined;
            return container;
        }, true);
        
        integration.Enable();
        var getPin = () => null;
        var getZip = () => null;
        integration.OnClick("copyZipBtn", () => {
            const zip = getZip();
            if(!zip) {
                Toast.Error("Postcodecijfers zijn nog niet geladen");
                return;
            }
            Clipboard.Copy(zip);
            Toast.Success("Postcodecijfers gekopieerd!");
        });
        integration.OnClick("copyPinBtn", () => {
            const pin = getPin();
            if(!pin) {
                Toast.Error("Pin is nog niet geladen");
                return;
            }
            Clipboard.Copy(pin);
            Toast.Success("Pin gekopieerd!");
        });
        const appointmentIntegrator = async() => {
            await new Promise(resolve => setTimeout(resolve, 200)); //Wait for react
            const appointmentIDResults = /https:\/\/app\.studentaanhuis\.nl\/appointments\/([a-zA-Z0-9\-]+)\??/.exec(window.location.href);
            if(!(appointmentIDResults && appointmentIDResults.length === 2)) return;
            const appointmentID = appointmentIDResults[1];
            const response = await fetch("https://app.studentaanhuis.nl/api/graphql", {
                "headers": {
                    "accept": "*/*",
                    "accept-language": "nl,en;q=0.9,en-GB;q=0.8,en-US;q=0.7,nl-NL;q=0.6",
                    "content-type": "application/json",
                    "priority": "u=1, i"
                },
                "referrer": window.location.href,
                "body": `[{\"query\":\"query GetAppointments($id: [String]) {\\n  appointments(id: $id) {\\n    data {\\n      ...PlannedAppointmentsFragment\\n    }\\n  }\\n}\\n\\nfragment PlannedAppointmentsFragment on Appointment {\\n  id\\n  status\\n  date\\n  from\\n  until\\n  client {\\n    firstName\\n    lastName\\n    email\\n  }\\n  internalNote\\n  externalNote\\n  plannedBy {\\n    firstName\\n    lastName\\n  }\\n  student {\\n    firstName\\n    lastName\\n    user {\\n      email\\n    }\\n  }\\n  service {\\n    icon\\n    name\\n  }\\n  ticket {\\n    id\\n    client {\\n      postalCode\\n    }\\n  }\\n  assignedForms {\\n    id\\n    description\\n    form {\\n      name\\n    }\\n  }\\n  sendConfirmationClient\\n  sendConfirmationStudent\\n  hasRelatedAppointments\\n  insertedAt\\n  requests {\\n    response\\n    student {\\n      firstName\\n      lastName\\n    }\\n  }\\n  tasks {\\n    ...TaskFragment\\n  }\\n  workOrder {\\n    ...WorkOrderFragment\\n  }\\n  ticket {\\n    ...TicketFragment\\n  }\\n  appointments {\\n    id\\n  }\\n}\\n\\nfragment TaskFragment on Task {\\n  id\\n  deadline\\n  description\\n  completedAt\\n}\\n\\nfragment WorkOrderFragment on WorkOrder {\\n  status\\n  url\\n  pin\\n  completionMethod\\n}\\n\\nfragment TicketFragment on Ticket {\\n  id\\n  subject\\n  description\\n  ticketNumber\\n  insertedAt\\n  agent {\\n    firstName\\n    lastName\\n  }\\n  skills {\\n    id\\n    name\\n    skillGroup {\\n      serviceId\\n      name\\n    }\\n  }\\n  client {\\n    ...ClientFragment\\n  }\\n  status\\n  appointments {\\n    id\\n  }\\n}\\n\\nfragment ClientFragment on Client {\\n  id\\n  externalId\\n  firstName\\n  lastName\\n  email\\n  customerNumber\\n  ...GuardianFragment\\n  phone\\n  street\\n  postalCode\\n  city\\n  hasSubscription\\n  subscriptions {\\n    ...SubscriptionFragment\\n  }\\n}\\n\\nfragment GuardianFragment on Client {\\n  guardianFullName\\n  guardianEmail\\n  guardianPhone\\n}\\n\\nfragment SubscriptionFragment on FinanceSubscription {\\n  id\\n  name\\n  startAt\\n  endAt\\n  status\\n}\",\"variables\":{\"id\":[\"${appointmentID}\"]}}]`,
                "method": "POST",
                "mode": "cors",
                "credentials": "include"
            });
            if(response && response.ok) {
                const responseData = await response.json();
                if(responseData) {
                    const appointmentData = responseData[0].payload.data.appointments.data[0];
                    const workOrderPin = appointmentData.workOrder.pin;
                    const postalCodeResult = /([0-9]+).+/.exec(appointmentData.ticket.client.postalCode);
                    var postalCode = "unknown";
                    if(postalCodeResult && postalCodeResult.length === 2) {
                        postalCode = postalCodeResult[1];
                    }
                    const applyWerkbonDetails = () => {
                        const displayZipcode = document.getElementById("sah-extensions-werkbon-postcode");
                        const displayPin = document.getElementById("sah-extensions-werkbon-pin");
                        if(displayZipcode) displayZipcode.innerText = postalCode;
                        if(displayPin) displayPin.innerText = workOrderPin;
                    };

                    integration.AddPostInjectionHandler(applyWerkbonDetails);
                    applyWerkbonDetails();
                    getPin = () => workOrderPin;
                    getZip = () => postalCode;
                }
            }
        };
        appointmentIntegrator();
        navigation.addEventListener("navigate", _ => appointmentIntegrator());
    }

    async ColorAppointmentOptions() {
        var observer = new MutationObserver(() => {
            this.ApplyAppointmentOptionColors();
        });
        var appointmentsContainer = this.FindAppointmentsContainer();
        while(!appointmentsContainer) {
            await new Promise(resolve => setTimeout(resolve, 100));
            appointmentsContainer = this.FindAppointmentsContainer();
        }
        observer.observe(appointmentsContainer, { attributes: true, childList: true, subtree: true });
        this.ApplyAppointmentOptionColors();
    }

    ApplyAppointmentOptionColors() {
        var options = Array.from(document.querySelectorAll("label > input")).map(x => x.parentElement);
        options = options.slice(0,options.length - 1); //slice out andere datum & tijd
        options.forEach(x => {
            const innerText = x.innerText;
            const afstandBuitenGebiedResults = /\+(.+) km/.exec(innerText);
            var hasCapaciteiten = !(x.querySelector("svg")?.classList?.contains("text-danger-500"));
            if(!innerText.match("Capaciteiten")) hasCapaciteiten = true;
            if(hasCapaciteiten && !afstandBuitenGebiedResults) {
                x.style.backgroundColor = "#e3fff2";
                return;
            }
            const afstandBuitenGebied = afstandBuitenGebiedResults ? parseFloat(afstandBuitenGebiedResults[1]) : undefined;
            if(hasCapaciteiten && afstandBuitenGebied && afstandBuitenGebied < 0.4) {
                x.style.backgroundColor = "#fff2b8";
                return;
            }
            x.style.backgroundColor = "#ffdfdf";
        });
    }

    FindAppointmentsContainer() {
        return document.querySelector("#app > main > div > div > section > section > section");
    }

    async SendDetailsToSteam() {
        const student = await Nexus.GetStudent();
        if(!student || !student.success) {
            ErrorHandler.Error("Kon geen student gegevens verkrijgen!");
            return;
        }

        const studentNexusID = student.me.student_id;
        const studentDetails = await Nexus.GetStudentDetails(studentNexusID);
        if(!studentDetails) {
            ErrorHandler.Error("Kon geen student gegevens verkrijgen!");
            return;
        }

        const dialog = Nexus.GetDialog();
        const pin = Nexus.GetPin(dialog);
        const sections = Nexus.GetSections(dialog);
        const customer = Nexus.GetCustomerInfo(sections);
        const appointment = Nexus.GetAppointmentInfo(sections);
        if(!pin) {
            ErrorHandler.Error("Fout bij het ophalen van de werkbon pin!");
            return;
        }
        if(!customer) {
            ErrorHandler.Error("Fout bij het ophalen van klant gegevens!");
            return;
        }
        if(!appointment) {
            ErrorHandler.Error("Fout bij het ophalen van afspraak gegevens!");
            return;
        }

        const zohoQuery = `${customer.email} ${customer.phone}`;
        const request = {
            werkbonPin: pin,
            appointment: appointment,
            query: zohoQuery,
            route: customer.route,
            student: {
                name: studentDetails.firstName,
                lastName: studentDetails.lastName,
                studentNumber: studentDetails.studentNumber,
                id: studentNexusID,
            }
        };
        
        Toast.Info("Aanvraag naar zoho verzonden...");
        this.client.SendTabRequest("zoho", "sendHoaAppointmentToSteam", request);
    }

    async OpenCustomerZoho() {
        const dialog = Nexus.GetDialog();
        const sections = Nexus.GetSections(dialog);
        const customer = Nexus.GetCustomerInfo(sections);
        if(!customer) {
            ErrorHandler.Error("Fout bij het ophalen van klant gegevens!");
            return;
        }

        const zohoQuery = `${customer.email} ${customer.phone}`;
        const request = {
            query: zohoQuery
        };

        Toast.Info("Aanvraag naar zoho verzonden...");
        this.client.SendTabRequest("zoho", "openCustomer", request);
    }
}