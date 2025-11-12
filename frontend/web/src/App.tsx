import { ConnectButton } from '@rainbow-me/rainbowkit';
import '@rainbow-me/rainbowkit/styles.css';
import React, { useEffect, useState } from "react";
import { getContractReadOnly, getContractWithSigner } from "./components/useContract";
import "./App.css";
import { useAccount } from 'wagmi';
import { useFhevm, useEncrypt, useDecrypt } from '../fhevm-sdk/src';
import { ethers } from 'ethers';

interface GiftCardData {
  id: string;
  name: string;
  encryptedValue: string;
  discountRate: number;
  brand: string;
  description: string;
  creator: string;
  timestamp: number;
  isVerified?: boolean;
  decryptedValue?: number;
}

const App: React.FC = () => {
  const { address, isConnected } = useAccount();
  const [loading, setLoading] = useState(true);
  const [giftCards, setGiftCards] = useState<GiftCardData[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creatingCard, setCreatingCard] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{ visible: boolean; status: "pending" | "success" | "error"; message: string; }>({ 
    visible: false, 
    status: "pending", 
    message: "" 
  });
  const [newCardData, setNewCardData] = useState({ name: "", value: "", discount: "", brand: "" });
  const [selectedCard, setSelectedCard] = useState<GiftCardData | null>(null);
  const [decryptedValue, setDecryptedValue] = useState<number | null>(null);
  const [isDecrypting, setIsDecrypting] = useState(false);
  const [contractAddress, setContractAddress] = useState("");
  const [fhevmInitializing, setFhevmInitializing] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [filterBrand, setFilterBrand] = useState("all");
  const [showFAQ, setShowFAQ] = useState(false);

  const { status, initialize, isInitialized } = useFhevm();
  const { encrypt, isEncrypting } = useEncrypt();
  const { verifyDecryption, isDecrypting: fheIsDecrypting } = useDecrypt();

  useEffect(() => {
    const initFhevmAfterConnection = async () => {
      if (!isConnected || isInitialized || fhevmInitializing) return;
      
      try {
        setFhevmInitializing(true);
        await initialize();
      } catch (error) {
        setTransactionStatus({ 
          visible: true, 
          status: "error", 
          message: "FHEVM initialization failed" 
        });
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      } finally {
        setFhevmInitializing(false);
      }
    };

    initFhevmAfterConnection();
  }, [isConnected, isInitialized, initialize, fhevmInitializing]);

  useEffect(() => {
    const loadDataAndContract = async () => {
      if (!isConnected) {
        setLoading(false);
        return;
      }
      
      try {
        await loadData();
        const contract = await getContractReadOnly();
        if (contract) setContractAddress(await contract.getAddress());
      } catch (error) {
        console.error('Failed to load data:', error);
      } finally {
        setLoading(false);
      }
    };

    loadDataAndContract();
  }, [isConnected]);

  const loadData = async () => {
    if (!isConnected) return;
    
    setIsRefreshing(true);
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      
      const businessIds = await contract.getAllBusinessIds();
      const cardsList: GiftCardData[] = [];
      
      for (const businessId of businessIds) {
        try {
          const businessData = await contract.getBusinessData(businessId);
          cardsList.push({
            id: businessId,
            name: businessData.name,
            encryptedValue: businessId,
            discountRate: Number(businessData.publicValue1) || 0,
            brand: businessData.description,
            description: businessData.description,
            creator: businessData.creator,
            timestamp: Number(businessData.timestamp),
            isVerified: businessData.isVerified,
            decryptedValue: Number(businessData.decryptedValue) || 0
          });
        } catch (e) {
          console.error('Error loading gift card data:', e);
        }
      }
      
      setGiftCards(cardsList);
    } catch (e) {
      setTransactionStatus({ visible: true, status: "error", message: "Failed to load data" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    } finally { 
      setIsRefreshing(false); 
    }
  };

  const createCard = async () => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return; 
    }
    
    setCreatingCard(true);
    setTransactionStatus({ visible: true, status: "pending", message: "Creating gift card..." });
    
    try {
      const contract = await getContractWithSigner();
      if (!contract) throw new Error("Failed to get contract");
      
      const cardValue = parseInt(newCardData.value) || 0;
      const businessId = `giftcard-${Date.now()}`;
      
      const encryptedResult = await encrypt(contractAddress, address, cardValue);
      
      const tx = await contract.createBusinessData(
        businessId,
        newCardData.name,
        encryptedResult.encryptedData,
        encryptedResult.proof,
        parseInt(newCardData.discount) || 0,
        0,
        newCardData.brand
      );
      
      setTransactionStatus({ visible: true, status: "pending", message: "Confirming transaction..." });
      await tx.wait();
      
      setTransactionStatus({ visible: true, status: "success", message: "Card created!" });
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
      
      await loadData();
      setShowCreateModal(false);
      setNewCardData({ name: "", value: "", discount: "", brand: "" });
    } catch (e: any) {
      const errorMessage = e.message?.includes("user rejected transaction") 
        ? "Transaction rejected" 
        : "Creation failed";
      setTransactionStatus({ visible: true, status: "error", message: errorMessage });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    } finally { 
      setCreatingCard(false); 
    }
  };

  const decryptData = async (businessId: string): Promise<number | null> => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    }
    
    setIsDecrypting(true);
    try {
      const contractRead = await getContractReadOnly();
      if (!contractRead) return null;
      
      const businessData = await contractRead.getBusinessData(businessId);
      if (businessData.isVerified) {
        const storedValue = Number(businessData.decryptedValue) || 0;
        setDecryptedValue(storedValue);
        return storedValue;
      }
      
      const contractWrite = await getContractWithSigner();
      if (!contractWrite) return null;
      
      const encryptedValueHandle = await contractRead.getEncryptedValue(businessId);
      
      const result = await verifyDecryption(
        [encryptedValueHandle],
        contractAddress,
        (abiEncodedClearValues: string, decryptionProof: string) => 
          contractWrite.verifyDecryption(businessId, abiEncodedClearValues, decryptionProof)
      );
      
      setTransactionStatus({ visible: true, status: "pending", message: "Verifying..." });
      
      const clearValue = result.decryptionResult.clearValues[encryptedValueHandle];
      const numericValue = Number(clearValue);
      
      await loadData();
      setDecryptedValue(numericValue);
      return numericValue;
      
    } catch (e: any) { 
      if (e.message?.includes("Data already verified")) {
        await loadData();
        return null;
      }
      
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Decryption failed" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    } finally { 
      setIsDecrypting(false); 
    }
  };

  const filteredCards = giftCards.filter(card => {
    const matchesSearch = card.name.toLowerCase().includes(searchTerm.toLowerCase()) || 
                          card.brand.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesBrand = filterBrand === "all" || card.brand === filterBrand;
    return matchesSearch && matchesBrand;
  });

  const brands = Array.from(new Set(giftCards.map(card => card.brand)));

  const renderStats = () => {
    const totalCards = giftCards.length;
    const verifiedCards = giftCards.filter(c => c.isVerified).length;
    const avgDiscount = giftCards.length > 0 
      ? giftCards.reduce((sum, c) => sum + c.discountRate, 0) / giftCards.length 
      : 0;
    
    return (
      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-value">{totalCards}</div>
          <div className="stat-label">Total Cards</div>
        </div>
        <div className="stat-card">
          <div className="stat-value">{verifiedCards}</div>
          <div className="stat-label">Verified</div>
        </div>
        <div className="stat-card">
          <div className="stat-value">{avgDiscount.toFixed(1)}%</div>
          <div className="stat-label">Avg Discount</div>
        </div>
      </div>
    );
  };

  const renderFAQ = () => (
    <div className="faq-section">
      <h3>Frequently Asked Questions</h3>
      <div className="faq-item">
        <div className="faq-question">How are gift card values protected?</div>
        <div className="faq-answer">All card values are encrypted using FHE technology, ensuring only authorized parties can access decrypted values.</div>
      </div>
      <div className="faq-item">
        <div className="faq-question">How does verification work?</div>
        <div className="faq-answer">Verification involves decrypting the value off-chain and submitting proof to the blockchain for validation.</div>
      </div>
      <div className="faq-item">
        <div className="faq-question">Is this platform secure?</div>
        <div className="faq-answer">Yes, all transactions use blockchain technology with FHE encryption for maximum security.</div>
      </div>
    </div>
  );

  if (!isConnected) {
    return (
      <div className="app-container">
        <header className="app-header">
          <div className="logo">
            <h1>GiftSwap_Z 🔐</h1>
            <p>Private Gift Card Trading</p>
          </div>
          <div className="header-actions">
            <div className="wallet-connect-wrapper">
              <ConnectButton accountStatus="address" chainStatus="icon" showBalance={false}/>
            </div>
          </div>
        </header>
        
        <div className="connection-prompt">
          <div className="connection-content">
            <div className="connection-icon">💳</div>
            <h2>Connect Wallet to Trade Gift Cards</h2>
            <p>Securely trade gift cards with fully encrypted values using FHE technology.</p>
            <div className="connection-steps">
              <div className="step">
                <span>1</span>
                <p>Connect your wallet</p>
              </div>
              <div className="step">
                <span>2</span>
                <p>Create or purchase encrypted gift cards</p>
              </div>
              <div className="step">
                <span>3</span>
                <p>Verify card values securely</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!isInitialized || fhevmInitializing) {
    return (
      <div className="loading-screen">
        <div className="fhe-spinner"></div>
        <p>Initializing FHE System...</p>
        <p>Status: {fhevmInitializing ? "Initializing" : status}</p>
      </div>
    );
  }

  if (loading) return (
    <div className="loading-screen">
      <div className="fhe-spinner"></div>
      <p>Loading encrypted marketplace...</p>
    </div>
  );

  return (
    <div className="app-container">
      <header className="app-header">
        <div className="logo">
          <h1>GiftSwap_Z 🔐</h1>
          <p>Private Gift Card Trading</p>
        </div>
        
        <div className="header-actions">
          <button 
            onClick={() => setShowCreateModal(true)} 
            className="create-btn"
          >
            + List Card
          </button>
          <div className="wallet-connect-wrapper">
            <ConnectButton accountStatus="address" chainStatus="icon" showBalance={false}/>
          </div>
        </div>
      </header>
      
      <div className="main-content">
        <div className="controls-section">
          <div className="search-filter">
            <input 
              type="text" 
              placeholder="Search cards..." 
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="search-input"
            />
            <select 
              value={filterBrand} 
              onChange={(e) => setFilterBrand(e.target.value)}
              className="brand-filter"
            >
              <option value="all">All Brands</option>
              {brands.map((brand, index) => (
                <option key={index} value={brand}>{brand}</option>
              ))}
            </select>
          </div>
          <button 
            className="toggle-faq"
            onClick={() => setShowFAQ(!showFAQ)}
          >
            {showFAQ ? "Hide FAQ" : "Show FAQ"}
          </button>
        </div>
        
        {showFAQ && renderFAQ()}
        
        <div className="stats-section">
          <h2>Marketplace Stats</h2>
          {renderStats()}
        </div>
        
        <div className="cards-section">
          <div className="section-header">
            <h2>Available Gift Cards</h2>
            <button 
              onClick={loadData} 
              className="refresh-btn" 
              disabled={isRefreshing}
            >
              {isRefreshing ? "Refreshing..." : "Refresh"}
            </button>
          </div>
          
          <div className="cards-grid">
            {filteredCards.length === 0 ? (
              <div className="no-cards">
                <p>No gift cards found</p>
                <button 
                  className="create-btn" 
                  onClick={() => setShowCreateModal(true)}
                >
                  List First Card
                </button>
              </div>
            ) : filteredCards.map((card, index) => (
              <div 
                className={`card-item ${selectedCard?.id === card.id ? "selected" : ""} ${card.isVerified ? "verified" : ""}`} 
                key={index}
                onClick={() => {
                  setSelectedCard(card);
                  setDecryptedValue(null);
                }}
              >
                <div className="card-brand">{card.brand}</div>
                <div className="card-name">{card.name}</div>
                <div className="card-discount">{card.discountRate}% OFF</div>
                <div className="card-status">
                  {card.isVerified ? "✅ Verified" : "🔓 Unverified"}
                </div>
                <div className="card-creator">By: {card.creator.substring(0, 6)}...{card.creator.substring(38)}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
      
      {showCreateModal && (
        <ModalCreateCard 
          onSubmit={createCard} 
          onClose={() => setShowCreateModal(false)} 
          creating={creatingCard} 
          cardData={newCardData} 
          setCardData={setNewCardData}
          isEncrypting={isEncrypting}
        />
      )}
      
      {selectedCard && (
        <CardDetailModal 
          card={selectedCard} 
          onClose={() => { 
            setSelectedCard(null); 
            setDecryptedValue(null); 
          }} 
          decryptedValue={decryptedValue} 
          isDecrypting={isDecrypting || fheIsDecrypting} 
          decryptData={() => decryptData(selectedCard.id)}
        />
      )}
      
      {transactionStatus.visible && (
        <div className="transaction-modal">
          <div className="transaction-content">
            <div className={`transaction-icon ${transactionStatus.status}`}>
              {transactionStatus.status === "pending" && <div className="fhe-spinner"></div>}
              {transactionStatus.status === "success" && <div className="success-icon">✓</div>}
              {transactionStatus.status === "error" && <div className="error-icon">✗</div>}
            </div>
            <div className="transaction-message">{transactionStatus.message}</div>
          </div>
        </div>
      )}
    </div>
  );
};

const ModalCreateCard: React.FC<{
  onSubmit: () => void; 
  onClose: () => void; 
  creating: boolean;
  cardData: any;
  setCardData: (data: any) => void;
  isEncrypting: boolean;
}> = ({ onSubmit, onClose, creating, cardData, setCardData, isEncrypting }) => {
  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    if (name === 'value') {
      const intValue = value.replace(/[^\d]/g, '');
      setCardData({ ...cardData, [name]: intValue });
    } else {
      setCardData({ ...cardData, [name]: value });
    }
  };

  return (
    <div className="modal-overlay">
      <div className="create-card-modal">
        <div className="modal-header">
          <h2>List New Gift Card</h2>
          <button onClick={onClose} className="close-modal">&times;</button>
        </div>
        
        <div className="modal-body">
          <div className="fhe-notice">
            <strong>FHE 🔐 Encryption</strong>
            <p>Card value encrypted with Zama FHE (Integer only)</p>
          </div>
          
          <div className="form-group">
            <label>Card Name *</label>
            <input 
              type="text" 
              name="name" 
              value={cardData.name} 
              onChange={handleChange} 
              placeholder="Enter card name..." 
            />
          </div>
          
          <div className="form-group">
            <label>Card Value (Integer) *</label>
            <input 
              type="number" 
              name="value" 
              value={cardData.value} 
              onChange={handleChange} 
              placeholder="Enter card value..." 
              step="1"
              min="0"
            />
            <div className="data-type-label">FHE Encrypted</div>
          </div>
          
          <div className="form-group">
            <label>Discount Rate (%) *</label>
            <input 
              type="number" 
              min="1" 
              max="99" 
              name="discount" 
              value={cardData.discount} 
              onChange={handleChange} 
              placeholder="Enter discount..." 
            />
            <div className="data-type-label">Public Data</div>
          </div>
          
          <div className="form-group">
            <label>Brand *</label>
            <input 
              type="text" 
              name="brand" 
              value={cardData.brand} 
              onChange={handleChange} 
              placeholder="Enter brand..." 
            />
          </div>
        </div>
        
        <div className="modal-footer">
          <button onClick={onClose} className="cancel-btn">Cancel</button>
          <button 
            onClick={onSubmit} 
            disabled={creating || isEncrypting || !cardData.name || !cardData.value || !cardData.discount || !cardData.brand} 
            className="submit-btn"
          >
            {creating || isEncrypting ? "Encrypting..." : "List Card"}
          </button>
        </div>
      </div>
    </div>
  );
};

const CardDetailModal: React.FC<{
  card: GiftCardData;
  onClose: () => void;
  decryptedValue: number | null;
  isDecrypting: boolean;
  decryptData: () => Promise<number | null>;
}> = ({ card, onClose, decryptedValue, isDecrypting, decryptData }) => {
  const handleDecrypt = async () => {
    if (decryptedValue !== null) return;
    await decryptData();
  };

  return (
    <div className="modal-overlay">
      <div className="card-detail-modal">
        <div className="modal-header">
          <h2>Gift Card Details</h2>
          <button onClick={onClose} className="close-modal">&times;</button>
        </div>
        
        <div className="modal-body">
          <div className="card-info">
            <div className="info-item">
              <span>Brand:</span>
              <strong>{card.brand}</strong>
            </div>
            <div className="info-item">
              <span>Card Name:</span>
              <strong>{card.name}</strong>
            </div>
            <div className="info-item">
              <span>Discount:</span>
              <strong>{card.discountRate}% OFF</strong>
            </div>
            <div className="info-item">
              <span>Listed By:</span>
              <strong>{card.creator.substring(0, 6)}...{card.creator.substring(38)}</strong>
            </div>
            <div className="info-item">
              <span>Date Listed:</span>
              <strong>{new Date(card.timestamp * 1000).toLocaleDateString()}</strong>
            </div>
          </div>
          
          <div className="data-section">
            <h3>Encrypted Card Value</h3>
            
            <div className="data-row">
              <div className="data-label">Card Value:</div>
              <div className="data-value">
                {card.isVerified && card.decryptedValue ? 
                  `$${card.decryptedValue} (Verified)` : 
                  decryptedValue !== null ? 
                  `$${decryptedValue} (Decrypted)` : 
                  "🔒 FHE Encrypted"
                }
              </div>
              <button 
                className={`decrypt-btn ${(card.isVerified || decryptedValue !== null) ? 'decrypted' : ''}`}
                onClick={handleDecrypt} 
                disabled={isDecrypting}
              >
                {isDecrypting ? (
                  "🔓 Verifying..."
                ) : card.isVerified ? (
                  "✅ Verified"
                ) : decryptedValue !== null ? (
                  "🔄 Re-verify"
                ) : (
                  "🔓 Verify Value"
                )}
              </button>
            </div>
            
            <div className="fhe-info">
              <div className="fhe-icon">🔐</div>
              <div>
                <strong>FHE 🔐 Encrypted Value</strong>
                <p>Card value is encrypted on-chain. Verify to decrypt and confirm value.</p>
              </div>
            </div>
          </div>
        </div>
        
        <div className="modal-footer">
          <button onClick={onClose} className="close-btn">Close</button>
          {!card.isVerified && (
            <button 
              onClick={handleDecrypt} 
              disabled={isDecrypting}
              className="verify-btn"
            >
              Verify on-chain
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default App;


